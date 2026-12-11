import { imageAttachmentPurpose } from '@/features/chatbot/imageAttachmentPurpose';

it.each(['Đọc phiếu này và đề xuất cập nhật thông tin InBody của tôi', 'đọc phiếu này', 'Trích xuất phiếu', 'phiếu đo cơ thể'])('routes %s to InBody upload', (message) => {
  expect(imageAttachmentPurpose(message)).toBe('INBODY');
});
it('preserves explicit InBody selection and ordinary exercise uploads', () => {
  expect(imageAttachmentPurpose('Xem ảnh này', 'INBODY')).toBe('INBODY');
  expect(imageAttachmentPurpose('Đây là bài tập gì')).toBe('EXERCISE');
});
