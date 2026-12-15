import { readFileSync } from 'fs';
import { join } from 'path';

test.each(['my-qr', 'qr', 'qr-profile'])('%s delegates to the inbox without writing', name => {
  const file = readFileSync(join(__dirname, '../app/(app)/coaching', name + '.tsx'), 'utf8');
  expect(file).toContain('/(app)/(tabs)/messages');
  expect(file).not.toMatch(/CameraView|requestTrainer|inviteStudent/);
});
