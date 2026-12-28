import { equipment, limitations, rangeSelection, hintFor } from '../features/chatbot/ChatReply';

it('encodes selected equipment and exclusive choices for range clarification', () => {
  expect(rangeSelection(equipment.filter(x => ['eq-db', 'eq-band'].includes(x.key)), 'equipment'))
    .toEqual({ equipment: ['DUMBBELL', 'RESISTANCE_BAND'], bodyweightOnly: false, allowBodyweight: true });
  expect(rangeSelection(equipment.filter(x => x.exclusive), 'equipment'))
    .toEqual({ equipment: [], bodyweightOnly: true, allowBodyweight: true });
  expect(rangeSelection(limitations.filter(x => x.exclusive), 'limitations'))
    .toEqual({ limitations: [], noLimitations: true, requireGeneration: true });
  expect(rangeSelection(limitations.filter(x => x.key === 'lim-knee'), 'limitations'))
    .toEqual({ limitations: ['Đau gối'], noLimitations: false, requireGeneration: true });
});

it('uses the active preference when a message contains multiple questions', () => {
  const prompt = 'Mỗi buổi bao lâu? Có dụng cụ nào?';
  expect(hintFor(prompt, 'preferredSessionMinutes')).toContain('30 phút');
  expect(hintFor(prompt, 'preferredDaysPerWeek')).toContain('3 buổi');
});
