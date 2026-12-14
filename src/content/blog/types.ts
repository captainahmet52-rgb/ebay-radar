/**
 * Blog yazısı şeması — CMS/MDX yok; içerik repoda tipli modüller olarak durur.
 * İçerik saf veridir (JSX/className yok) → vitest ile doğrulanır.
 */
export interface BlogSection {
  /** H2 */
  heading: string;
  paragraphs: string[];
  /** Madde işaretli liste (paragraflardan sonra) */
  bullets?: string[];
  /** Numaralı adımlar (paragraflardan sonra) */
  steps?: string[];
}

export interface BlogPost {
  slug: string;
  /** H1 + <title> — en fazla 60 karakter (marka eki yok) */
  title: string;
  /** meta description — en fazla 160 karakter */
  description: string;
  /** Yayın tarihi, ISO (YYYY-MM-DD) */
  date: string;
  /** Okuma süresi için etiket (ör. "Başlangıç") */
  category: string;
  /** Yazının yönlendirdiği açılış sayfası */
  landingPath: string;
  landingLabel: string;
  /** Girişte gösterilen özet paragraf */
  intro: string;
  sections: BlogSection[];
}
