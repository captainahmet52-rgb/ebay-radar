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

export interface BlogTool {
  /** Mutlak yol, ör. "/ebay-kar-hesaplama" */
  path: string;
  label: string;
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
  /** Konuyla ilgili diğer yazıların slug'ları (öncelik sırasıyla); kalan yer diğer yazılarla doldurulur */
  related?: string[];
  /** Yazının sonunda önerilen ücretsiz araç sayfası (varsa) */
  tool?: BlogTool;
}
