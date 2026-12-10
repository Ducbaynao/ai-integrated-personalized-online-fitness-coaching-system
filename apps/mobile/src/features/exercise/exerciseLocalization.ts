import translations from './exerciseVietnamese.json';
import type { ExerciseDetail } from '@/types/exercise';

const labels: Record<string, string> = {
  Barbell: 'Tạ đòn', Bench: 'Ghế tập', Bodyweight: 'Trọng lượng cơ thể', Cable: 'Máy cáp',
  Dumbbell: 'Tạ đơn', 'Incline bench': 'Ghế dốc', Machine: 'Máy tập', Mat: 'Thảm tập',
  'Pull-up bar': 'Xà đơn', Treadmill: 'Máy chạy bộ', chest: 'Ngực', back: 'Lưng', arms: 'Tay',
  legs: 'Chân', shoulders: 'Vai', 'bodyweight cardio': 'Trọng lượng cơ thể & tim mạch',
  'Chest (Pectoralis major)': 'Cơ ngực lớn', 'Biceps (Biceps brachii)': 'Cơ nhị đầu',
  'Calf (Gastrocnemius)': 'Cơ bụng chân', 'Abs (Rectus abdominis)': 'Cơ bụng thẳng',
  'Forearm (Brachioradialis)': 'Cơ cánh tay quay', 'Glutes (Gluteus maximus)': 'Cơ mông lớn',
  'Hamstrings (Biceps femoris)': 'Cơ đùi sau', 'Lats (Latissimus dorsi)': 'Cơ xô',
  'Lower back (Erector spinae)': 'Cơ dựng sống', 'Quadriceps (Quadriceps femoris)': 'Cơ tứ đầu đùi',
  'Rear shoulder (Posterior deltoid)': 'Vai sau', 'Shoulder (Deltoid)': 'Cơ vai',
  'Side abs (Obliques)': 'Cơ bụng chéo', 'Soleus (calf)': 'Cơ dép (bắp chân)',
  'Trapezius (Trapezius)': 'Cơ thang', 'Triceps (Triceps brachii)': 'Cơ tam đầu',
  'Upper-arm flexor (Brachialis)': 'Cơ cánh tay', 'GymStar · 42 exercises': 'GymStar · 42 bài tập',
  PUSH: 'Đẩy', PULL: 'Kéo', SQUAT: 'Ngồi xuống (squat)', HINGE: 'Gập hông', LUNGE: 'Chùng chân',
  CORE_STABILITY: 'Giữ ổn định thân người', LOCOMOTION: 'Di chuyển',
  ISOLATION: 'Cô lập nhóm cơ', MOBILITY: 'Vận động linh hoạt',
  CARRY: 'Mang tạ', ROTATION: 'Xoay thân', ISOMETRIC: 'Giữ tĩnh', CARDIO: 'Tim mạch',
};
export const exerciseLabelVietnamese = (value: string) => labels[value] ?? value;

/** Match the retained source exactly: custom/Admin prose is never replaced by a code lookup. */
export function exerciseDetailVietnamese(detail: ExerciseDetail): ExerciseDetail {
  const entry = (translations as Record<string, { source: { description: string; instructions: string }; vi: { description: string; instructions: string } }>)[detail.code];
  const translate = (field: 'description' | 'instructions', value: string | null) =>
    entry && value && value === entry.source[field] ? entry.vi[field] : value;
  const option = <T extends { name: string }>(value: T): T => ({ ...value, name: exerciseLabelVietnamese(value.name) });
  return { ...detail, description: translate('description', detail.description), instructions: translate('instructions', detail.instructions),
    category: detail.category && option(detail.category),
    movementPattern: detail.movementPattern && exerciseLabelVietnamese(detail.movementPattern),
    tags: detail.tags.map(option),
    variations: detail.variations.map(v => ({ ...v,
      description: translate('description', v.description), instructions: translate('instructions', v.instructions),
      muscles: v.muscles.map(option), equipment: v.equipment.map(option),
    })),
  };
}
