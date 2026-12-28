import {equipment,limitations,replyText,suggestions,togglePick} from '@/features/chatbot/ChatReply';

it('keeps free text intact and avoids repeating the same item',()=>{
  expect(replyText([], ' Tập lúc 7:30, nghỉ thứ 3; 4 ')).toBe('Tập lúc 7:30, nghỉ thứ 3; 4');
  expect(replyText([equipment[0]],'tạ đơn, Xà đơn')).toBe('Tạ đơn, Xà đơn');
  expect(replyText([equipment[0]],'Tôi tập 1,5 giờ; ở nhà')).toBe('Tạ đơn. Tôi tập 1,5 giờ; ở nhà');
});
it('distinguishes multiple answers, mutually exclusive answers and toggling off',()=>{
  const pair=togglePick([equipment[0]],equipment[1],true);
  expect(replyText(pair,'')).toBe('Tạ đơn, Tạ đòn');
  expect(togglePick(pair,equipment[5],true)).toEqual([equipment[5]]);
  expect(togglePick([equipment[5]],equipment[1],true)).toEqual([equipment[1]]);
  expect(togglePick(pair,equipment[0])).toEqual([equipment[1]]);
  expect(togglePick([limitations[1]],limitations[4],true)).toEqual([limitations[4]]);
  const weeks=suggestions('Bạn muốn lên lịch tập cho bao nhiêu ngày (từ 1 đến 90 ngày)?');
  expect(replyText(togglePick([weeks[0]],weeks[2]),'')).toBe('3 tuần');
});
it('offers context-specific options and leaves an unknown question open',()=>{
  expect(suggestions('Bạn có dụng cụ nào?')).toEqual(equipment);
  expect(suggestions('Mục tiêu tập luyện?')[0].label).toBe('Tăng cơ');
  expect(suggestions('Có dị ứng gì không?')[0].exclusive).toBe(true);
  expect(suggestions('Bạn có thể giải thích thêm không?')).toEqual([]);
});

it('offers a choice when a new plan and an older draft are ambiguous',()=>{
  expect(suggestions('Bạn muốn tiếp tục yêu cầu hay giáo án đang có?').map(p=>p.label))
    .toEqual(['Tạo lịch tập mới','Tiếp tục bản nháp']);
});
