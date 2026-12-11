export type AiImagePurpose = 'EXERCISE' | 'INBODY';

/** Match the server's InBody intent vocabulary before choosing the upload endpoint. */
export function imageAttachmentPurpose(message: string, selected: AiImagePurpose = 'EXERCISE'): AiImagePurpose {
  return selected === 'INBODY' || /(?:inbody|phiếu\s+(?:inbody|đo\s+cơ\s+thể)|đọc\s+phiếu|trích\s+xuất\s+phiếu)/iu.test(message)
    ? 'INBODY' : 'EXERCISE';
}
