import { NextRequest, NextResponse } from "next/server";
import { absoluteUrl } from "@/lib/site";
import { exchangeCodeForTokens, OAUTH_SCOPE_VERSION } from "@/lib/ebay/oauth";
import { encryptToken } from "@/lib/crypto";
import { prisma } from "@/lib/prisma";
import { auth } from "@/lib/auth";
import { verifyState, OAUTH_STATE_MAX_AGE_MS } from "@/lib/oauth-state";
import { consumeOnce } from "@/lib/rate-limit";
import { isMarketplaceDisabled, normalizeEbayMarketplaceId } from "@/lib/ebay-markets";
import { addDays, STORE_TRIAL_DAYS } from "@/lib/store-access";
import { REFERRAL_MAX_BONUS_PER_STORE } from "@/lib/referral";
import { listingImportQueue, opsWatchQueue } from "@/lib/queues";
import { ensureSellerSetup } from "@/lib/ebay/policy-setup";
import { refreshAccountLimitsById } from "@/lib/ebay/selling-limits";
import { requeuePendingListings } from "@/lib/ebay/reauth-requeue";

// Commerce Identity API'si diğer eBay REST API'lerinden farklı olarak "apiz"
// gateway'inde yaşıyor — "api.ebay.com/commerce/identity/..." hep 404 döner.
// (apiz.ebay.com / apiz.sandbox.ebay.com curl ile doğrulandı, 2026-07-21.)
function getIdentityApiBaseUrl(): string {
  return process.env.EBAY_SANDBOX === "true"
    ? "https://apiz.sandbox.ebay.com"
    : "https://apiz.ebay.com";
}

/**
 * Fetches the immutable eBay userId from the Commerce Identity API.
 * commerce.identity.readonly scope must be included in the OAuth grant.
 * The access token is never logged.
 *
 * @throws Error when the HTTP call fails or the response is missing userId.
 */
interface EbayIdentity {
  userId: string;
  /** Pazar tespiti — desteklenen anahtar (EBAY_US/GB/DE/AU); bilinmiyorsa EBAY_US. */
  marketplace: string;
}

async function fetchEbayIdentity(accessToken: string): Promise<EbayIdentity> {
  const url = `${getIdentityApiBaseUrl()}/commerce/identity/v1/user/`;

  const response = await fetch(url, {
    method: "GET",
    headers: {
      // Do not log this header — it contains the bearer token.
      Authorization: `Bearer ${accessToken}`,
      "Content-Type": "application/json",
    },
  });

  if (!response.ok) {
    // Log the status only, never the token or raw body.
    console.error(
      "[ebay/callback] Identity API döndürdü:",
      response.status,
      response.statusText
    );
    throw new Error(
      `eBay Identity API hatası: ${response.status} ${response.statusText}`
    );
  }

  const data = (await response.json()) as {
    userId?: string;
    registrationMarketplaceId?: string;
  };

  if (!data.userId) {
    console.error("[ebay/callback] Identity API yanıtında userId alanı yok");
    throw new Error("eBay Identity API yanıtında userId alanı bulunamadı");
  }

  return {
    userId: data.userId,
    marketplace: normalizeEbayMarketplaceId(data.registrationMarketplaceId),
  };
}

export async function GET(req: NextRequest) {
  try {
    const { searchParams } = new URL(req.url);
    const code = searchParams.get("code");
    const state = searchParams.get("state"); // imzalı state

    if (!code || !state) {
      return NextResponse.redirect(absoluteUrl("/dashboard/settings?error=missing_params"));
    }

    // CSRF: state imzalı + kısa ömürlü olmalı. Geçersiz/expired ise reddet.
    const verified = verifyState(state);
    if (!verified) {
      return NextResponse.redirect(absoluteUrl("/dashboard/settings?error=invalid_state"));
    }

    // TEK KULLANIM: aynı state (nonce) ikinci kez oynatılamaz — çalınmış state'in
    // 10 dakikalık pencere içinde tekrar kullanılmasını (replay) engeller.
    const fresh = await consumeOnce(`oauth-state:${verified.nonce}`, OAUTH_STATE_MAX_AGE_MS);
    if (!fresh) {
      return NextResponse.redirect(absoluteUrl("/dashboard/settings?error=state_reused"));
    }

    // Hesabı bağlayacağımız userId DAİMA mevcut oturumdan gelir; state yalnız
    // CSRF koruması içindir. Oturum yoksa veya state ile eşleşmiyorsa reddet.
    const session = await auth();
    if (!session?.user?.id) {
      return NextResponse.redirect(absoluteUrl("/dashboard/settings?error=not_authenticated"));
    }
    if (session.user.id !== verified.userId) {
      return NextResponse.redirect(absoluteUrl("/dashboard/settings?error=state_mismatch"));
    }
    const ownerUserId = session.user.id;

    // Kullanıcı var mı?
    const user = await prisma.user.findUnique({
      where: { id: ownerUserId },
      select: { id: true, trialEndsAt: true, referralRewardDays: true },
    });
    if (!user) {
      return NextResponse.redirect(absoluteUrl("/dashboard/settings?error=invalid_state"));
    }

    // Code → tokens
    let tokens;
    try {
      tokens = await exchangeCodeForTokens(code);
    } catch (err) {
      console.error("[ebay/callback] Token değişimi başarısız:", err);
      return NextResponse.redirect(absoluteUrl("/dashboard/settings?error=token_exchange"));
    }

    // eBay Identity API'den gerçek (immutable) kullanıcı ID'sini + pazarı al.
    // Başarısız olursa DB'ye yazmadan yönlendir.
    let identity: EbayIdentity;
    try {
      identity = await fetchEbayIdentity(tokens.accessToken);
    } catch (err) {
      console.error("[ebay/callback] Identity fetch başarısız:", err);
      return NextResponse.redirect(absoluteUrl("/dashboard/settings?error=identity_fetch"));
    }

    // Kapalı pazar (Avrupa/DE): şirket/Impressum/KDV hazır olana kadar yeni mağaza bağlanmaz.
    // Hesap oluşturmadan dön — token'lar DB'ye hiç yazılmaz.
    if (isMarketplaceDisabled(identity.marketplace)) {
      return NextResponse.redirect(absoluteUrl("/dashboard/stores?error=marketplace_disabled"));
    }

    // Token'ları şifrele — düz metin DB'ye asla yazılmaz.
    const oauthTokenEncrypted = encryptToken(tokens.accessToken);
    const refreshTokenEncrypted = encryptToken(tokens.refreshToken);
    const tokenExpiresAt = new Date(Date.now() + tokens.expiresIn * 1000);

    // YENİDEN BAĞLAN ("Bağlantıyı Yenile"): aynı kullanıcı + aynı eBay mağazası zaten kayıtlıysa
    // yeni mağaza AÇMA — yalnız token'ları tazele ve yeni kapsam sürümünü (analytics + marketing
    // izni) işaretle. Deneme/paket/ilanlar olduğu gibi kalır.
    const existingAccount = await prisma.ebayAccount.findFirst({
      where: { userId: ownerUserId, ebayUserId: identity.userId },
      select: { id: true, needsReauth: true },
    });
    if (existingAccount) {
      await prisma.ebayAccount.update({
        where: { id: existingAccount.id },
        data: {
          oauthTokenEncrypted,
          refreshTokenEncrypted,
          tokenExpiresAt,
          ...(tokens.refreshTokenExpiresIn
            ? { refreshTokenExpiresAt: new Date(Date.now() + tokens.refreshTokenExpiresIn * 1000) }
            : {}),
          oauthScopeVersion: OAUTH_SCOPE_VERSION,
          // Bağlantı geri geldi: "koptu" bayrağını temizle (banner/rozet kalkar, yükleme yeniden başlar)
          needsReauth: false,
          reauthReason: null,
          reauthSince: null,
        },
      });
      if (existingAccount.needsReauth) {
        // Kopukken pending_publish'te takılan ilanları mevcut yayın hattına geri at. Hata bağlamayı bozmaz.
        try {
          const n = await requeuePendingListings(existingAccount.id);
          console.info(`[ebay/callback] yeniden bağlandı, bekleyen ilan ürünü kuyruğa atıldı: ${n}`);
        } catch (err) {
          console.error("[ebay/callback] bekleyen ilanlar kuyruğa atılamadı:", err instanceof Error ? err.message : err);
        }
      }
      return NextResponse.redirect(absoluteUrl("/dashboard/health?success=reconnected"));
    }

    // ── Bedava deneme uygunluğu (suistimal koruması) ──────────────────────────
    // İKİ kural birden:
    //   (1) KULLANICI ömür boyu 1 deneme — user.trialEndsAt bir kez set edilir, asla
    //       sıfırlanmaz; ikinci mağaza bedava deneme ALAMAZ.
    //   (2) Her eBay MAĞAZASI (immutable ebayUserId) GLOBAL 1 kez — EbayTrialHistory'de
    //       kaydı varsa, başka bir hesaba bağlansa bile bedava deneme YOK.
    // İhlalde: mağaza DONDURULMUŞ başlar (isActive=false, trialEndsAt=null); kullanıcı
    // paket alıp /activate ile açabilir. Böylece "hesap aç → bedava → tekrar" döngüsü kapanır.
    const userHadTrial = !!user.trialEndsAt;
    let ebayTrialUsed = false;
    if (!userHadTrial) {
      ebayTrialUsed = !!(await prisma.ebayTrialHistory.findUnique({
        where: { ebayUserId: identity.userId },
        select: { id: true },
      }));
    }
    const trialGranted = !userHadTrial && !ebayTrialUsed;

    // Deneme verilecekse davet ödülü günleri denemeye eklenir (mağaza başına azami sınır).
    const bonusDays = trialGranted
      ? Math.min(user.referralRewardDays ?? 0, REFERRAL_MAX_BONUS_PER_STORE)
      : 0;
    const trialEnd = trialGranted ? addDays(new Date(), STORE_TRIAL_DAYS + bonusDays) : null;

    const account = await prisma.ebayAccount.create({
      data: {
        userId: ownerUserId,
        ebayUserId: identity.userId,
        marketplace: identity.marketplace, // pazar otomatik tespit edildi
        oauthTokenEncrypted,
        refreshTokenEncrypted,
        tokenExpiresAt,
        oauthScopeVersion: OAUTH_SCOPE_VERSION,
        isActive: trialGranted,
        activatedAt: trialGranted ? new Date() : null,
        trialEndsAt: trialEnd,
      },
    });

    if (trialGranted) {
      // Denemeyi "tüketildi" işaretle: kullanıcı ömür-boyu bayrağı (trialEndsAt) +
      // bu eBay mağazasını global geçmişe yaz. Davet ödülü günlerini bakiyeden düş.
      await prisma.user.update({
        where: { id: ownerUserId },
        data: {
          trialEndsAt: trialEnd,
          ...(bonusDays > 0 ? { referralRewardDays: { decrement: bonusDays } } : {}),
        },
      });
      try {
        await prisma.ebayTrialHistory.create({
          data: { ebayUserId: identity.userId, userId: ownerUserId },
        });
      } catch (err) {
        // P2002 (eşzamanlı bağlanma araya girdi) → kayıt zaten var, sorun değil.
        console.error("[ebay/callback] trial history kaydı atlandı (zaten var olabilir):", err);
      }
    }

    // Pazarın (ABD/UK/AU/DE) standart Lean Automation politikaları + depo konumu
    // OTOMATİK kurulur — kullanıcı eBay'de hiçbir ayar yapmaz. Başarısız olursa
    // bağlamayı BOZMA. Yeni hesapta eBay "işletme politikaları" dahil etmeyi birkaç dk
    // işler, hemen ardından politika oluşturma çoğu zaman düşer → 10 dk sonra tek
    // seferlik tekrar kurulur; ardından ops-watch "setup-retry" 30 dk'da bir eksik
    // mağazaları tamamlar (ilk ilanı beklemeden). İlk ilanda da kurulum yine denenir.
    try {
      await ensureSellerSetup(account.id);
    } catch (err) {
      console.error(
        "[ebay/callback] politika kurulumu ertelendi (10 dk sonra + 30 dk'da bir tekrar denenecek):",
        err instanceof Error ? err.message : err
      );
      try {
        await opsWatchQueue.add("setup-retry", {}, { delay: 10 * 60 * 1000, jobId: `setup-retry-${account.id}` });
      } catch (queueErr) {
        console.error(
          "[ebay/callback] kurulum tekrar işi kuyruğa eklenemedi:",
          queueErr instanceof Error ? queueErr.message : queueErr
        );
      }
    }

    // eBay satış limitini oku + önerilen günlük yükleme planını hesapla (Sell Account
    // /privilege + GetUser). Başarısız olursa bağlamayı BOZMA: günlük yenileme işi
    // (ops-watch "limits") tekrar dener; o zamana kadar kullanıcının genel limiti geçerli.
    try {
      await refreshAccountLimitsById(account.id);
    } catch (err) {
      console.error(
        "[ebay/callback] satış limiti okunamadı (günlük yenilemede tekrar denenecek):",
        err instanceof Error ? err.message : err
      );
    }

    // Mağaza bağlanır bağlanmaz mevcut eBay ilanlarını OTOMATİK çek (KEŞİF fazı).
    // ÜCRETSİZ: yalnızca eBay'den çeker + SKU'daki ASIN'i sınıflar; scraper/Amazon YOK,
    // takip/fiyatlama BAŞLAMAZ (gölge modu — kullanıcı "takibi aç" diyene kadar dokunulmaz).
    // Hata olursa bağlama akışını BOZMA (yalnız logla, kullanıcı yine de bağlanmış olur).
    try {
      const imp = await prisma.listingImport.create({
        data: {
          userId: ownerUserId,
          ebayAccountId: account.id,
          status: "pending",
          source: "getmyebayselling",
        },
      });
      await listingImportQueue.add(
        "listing-import",
        { importId: imp.id },
        { jobId: `listing-import-${imp.id}` }
      );
    } catch (err) {
      console.error("[ebay/callback] otomatik ilan içe aktarma başlatılamadı:", err);
    }

    return NextResponse.redirect(absoluteUrl("/dashboard/settings?success=ebay_connected"));
  } catch (err) {
    console.error("[ebay/callback GET]", err);
    return NextResponse.redirect(absoluteUrl("/dashboard/settings?error=server_error"));
  }
}
