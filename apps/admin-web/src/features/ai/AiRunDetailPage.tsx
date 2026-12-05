import { Link, useParams } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { aiRunApi } from '../../services/aiRunApi.ts'
import { StatePanel } from '../../components/StatePanel.tsx'
import { QueryErrorPanel } from '../../components/QueryErrorPanel.tsx'
import { TechnicalDetails } from '../../components/TechnicalDetails.tsx'
import { formatAdminDate, formatOptionalNumber, enumLabel } from '../../components/adminPresentation.ts'
import { aiRequestLabel, aiPurposeLabel, aiStatusLabels } from './aiPresentation.ts'
export function AiRunDetailPage() {
 const {runId=''}=useParams()
 const query=useQuery({queryKey:['admin-ai-run-detail',runId],queryFn:()=>aiRunApi.getRunDetail(runId),enabled:!!runId,retry:false})
 if(query.isPending) return <StatePanel title="Đang tải chi tiết yêu cầu AI…" />
 if(query.isError) return <QueryErrorPanel title="Không tải được yêu cầu AI" error={query.error} onRetry={()=>void query.refetch()} />
 const run=query.data
 if(!run) return <StatePanel title="Chưa có dữ liệu yêu cầu AI" />
 return <section className="page-stack"><Link to="/ai/operations">Quay lại vận hành AI</Link><header><p className="eyebrow">Chi tiết yêu cầu AI</p><h1>{aiRequestLabel(run.requestType)}</h1><p>{aiPurposeLabel(run.purpose)}</p></header>
 <p className="policy-note">API chỉ cung cấp dữ liệu vận hành đã giới hạn; câu hỏi, câu trả lời và danh tính cá nhân không được mở qua màn này. Không có thao tác áp dụng hoặc chạy lại AI.</p>
 <section className="surface"><h2>Tiến trình xử lý</h2><dl className="details-list"><div><dt>Trạng thái</dt><dd>{aiStatusLabels[run.status]??'Chưa có nhãn trạng thái'}</dd></div><div><dt>Đối tượng</dt><dd>{run.requestType==='F01_GENERAL_KNOWLEDGE'?'Kiến thức chung':'Được ẩn trong dữ liệu vận hành'}</dd></div><div><dt>Chế độ</dt><dd>{run.evaluationOnly?'Chỉ đánh giá':'Yêu cầu nghiệp vụ'}</dd></div><div><dt>Model thật / mô phỏng</dt><dd>Chưa có metadata xác định trong phản hồi này</dd></div><div><dt>Vào hàng chờ</dt><dd>{formatAdminDate(run.queuedAt)}</dd></div><div><dt>Bắt đầu</dt><dd>{formatAdminDate(run.startedAt,run.status==='QUEUED'?'Chưa bắt đầu':'Chưa có thời gian bắt đầu')}</dd></div><div><dt>Kết thúc</dt><dd>{formatAdminDate(run.completedAt,['QUEUED','RUNNING'].includes(run.status)?'Chưa kết thúc':'Chưa có thời gian kết thúc')}</dd></div></dl></section>
 <section className="surface"><h2>Mức sử dụng và kết quả</h2><dl className="details-list"><div><dt>Thời gian xử lý</dt><dd>{formatOptionalNumber(run.latencyMs,'ms')}</dd></div><div><dt>Tổng token</dt><dd>{formatOptionalNumber(run.totalTokenCount,'token')}</dd></div><div><dt>Đầu vào / đầu ra</dt><dd>{formatOptionalNumber(run.inputTokenCount,'token')} / {formatOptionalNumber(run.outputTokenCount,'token')}</dd></div><div><dt>Lỗi</dt><dd>{run.errorCode?'Có lỗi được ghi nhận; mã gốc ở thông tin kỹ thuật':'Không có mã lỗi được ghi nhận'}</dd></div></dl></section>
 <section className="surface page-stack"><h2>Kết quả kiểm định</h2>{!run.validations?.length?<p>Chưa có bản ghi kiểm định riêng. Không suy ra rằng yêu cầu đã vượt mọi kiểm tra.</p>:<div className="table-scroll" role="region" tabIndex={0} aria-label="Kiểm định AI"><table><thead><tr><th>Bộ kiểm tra</th><th>Kết quả</th><th>Mức độ</th><th>Thời điểm</th></tr></thead><tbody>{run.validations.map(v=><tr key={v.id}><td><span>Bộ kiểm định được ghi nhận</span><TechnicalDetails items={[{label:'Mã bộ kiểm tra',value:v.validatorCode},{label:'Chi tiết được phép',value:v.details}]} /></td><td>{v.passed?'Đạt':'Không đạt'}</td><td>{enumLabel(v.severity)}</td><td>{formatAdminDate(v.createdAt)}</td></tr>)}</tbody></table></div>}</section>
 <section className="surface page-stack"><h2>Nguồn sử dụng</h2>{!run.citations?.length?<p>Chưa có nguồn trích dẫn được ghi nhận.</p>:run.citations.map((c,index)=><div key={`${c.chunkId}-${index}`}><strong>Nguồn xếp hạng {c.rank}</strong><p>Điểm tương đồng: {c.similarityScore??'Chưa có dữ liệu'}</p><TechnicalDetails items={[{label:'Mã đoạn trích',value:c.chunkId}]} /></div>)}</section>
 <TechnicalDetails items={[{label:'Mã lượt xử lý',value:run.id},{label:'Mã yêu cầu',value:run.requestType},{label:'Trạng thái gốc',value:run.status},{label:'Mã truy vết',value:run.correlationId},{label:'Phiên bản model',value:run.modelVersionId},{label:'Phiên bản chỉ dẫn',value:run.promptVersionId},{label:'Mã lỗi',value:run.errorCode}]} />
 </section>
}
