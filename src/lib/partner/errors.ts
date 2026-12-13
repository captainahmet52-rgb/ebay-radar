// Kullanıcıya olduğu gibi gösterilebilen (Türkçe) partner hatası.
export class PartnerError extends Error {
  constructor(message: string, readonly status = 400) {
    super(message);
  }
}
