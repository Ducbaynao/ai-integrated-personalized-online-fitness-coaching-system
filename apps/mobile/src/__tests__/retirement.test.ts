import { readFileSync } from 'fs';
import { join } from 'path';

const source = (file: string) => readFileSync(join(__dirname, '..', 'features', file + '.tsx'), 'utf8');

test('personal no longer owns goals or coaching', () => {
  expect(source('student/StudentPersonalScreen').match(/personal-coaching|onOpenGoals|hideGoals/g)).toBeNull();
});
test('single inbox, no duplicate invite row or shared voice category', () => {
  expect(source('chat/MessengerScreen').includes('Bạn bè và lời mời')).toBe(false);
  expect(source('chat/ConversationDetails').includes("kind: 'VOICE'")).toBe(false);
});

test('onboarding describes supported training choices', () => {
  expect(source('onboarding/ChoosePurposeScreen').includes('Theo dõi buổi tập, thực hiện giáo án và lựa chọn tự tập hoặc tập cùng huấn luyện viên.')).toBe(true);
});
test.each(['coaching/RelationshipDetailScreen','workout-plan/components/WorkoutPlanContextNotice',
  'trainer/TrainerHomeScreen','ai-knowledge/AiKnowledgeScreen','workout-plan/components/AiWorkoutProposalModal'])(
  '%s avoids obsolete fitness goal promises', file => {
    expect(source(file).match(/mục tiêu, kế hoạch|mục tiêu cá nhân|mục tiêu tập luyện|đầy đủ mục tiêu|sửa đổi mục tiêu|đối chiếu mục tiêu/i)?.[0]).toBeUndefined();
  });
