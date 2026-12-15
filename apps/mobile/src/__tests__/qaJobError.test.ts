import { QaJobError, qaJobMessage } from '@/services/agentQa';
import { chatbotError } from '@/features/chatbot/chatbotPresentation';
it('distinguishes a known failed meal generation from an unknown result without exposing its diagnostic code',()=>{
 const known=new QaJobError(409,{id:'turn',version:1,state:'FAILED',reason:'FOOD_GROUP:w1:d7:m0',published:false});
 expect(chatbotError(known)).toContain('Lượt này chưa lưu thay đổi nào');
 expect(chatbotError(known)).not.toContain('FOOD');
 expect(qaJobMessage({state:'FAILED',reason:'FOOD_GROUP',published:true})).toContain('Chưa xác định');
 expect(qaJobMessage({state:'CANCELLED'})).toContain('Đã hủy');
 expect(qaJobMessage({state:'FAILED',reason:'QUOTA'})).toContain('hạn mức');
});
