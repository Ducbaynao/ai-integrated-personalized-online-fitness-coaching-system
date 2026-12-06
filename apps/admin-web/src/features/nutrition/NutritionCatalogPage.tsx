import { ConfirmationDialog } from '../../components/ConfirmationDialog.tsx'
import { foodSourcePresentation, foodStatusLabels } from './foodSourcePresentation.ts'
import { TechnicalDetails } from '../../components/TechnicalDetails.tsx'
import { QueryErrorPanel } from '../../components/QueryErrorPanel.tsx'
import { formatOptionalNumber, formatAdminDate } from '../../components/adminPresentation.ts'
import { useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { ApiError } from '../../services/apiClient.ts'
import { nutritionCatalogApi, type CatalogFood, type RevisionInput } from '../../services/nutritionCatalogApi.ts'

type Command =
  | { kind: 'draft'; body: Parameters<typeof nutritionCatalogApi.draft>[0] }
  | { kind: 'revise'; id: string; body: Parameters<typeof nutritionCatalogApi.revise>[1] }
  | { kind: 'transition'; id: string; body: Parameters<typeof nutritionCatalogApi.transition>[1] }

export function NutritionCatalogPage() {
  const client = useQueryClient()
  const [search,setSearch] = useState(''), [status,setStatus] = useState(''), [page,setPage] = useState(0)
  const query = useQuery({ queryKey: ['admin-nutrition-catalog',search,status,page], queryFn: () => nutritionCatalogApi.page(search,status,page), retry: false })
  const [selected, setSelected] = useState<CatalogFood | null>(null)
  const [fdcId, setFdcId] = useState('')
  const [release, setRelease] = useState('')
  const [sourceDate, setSourceDate] = useState('')
  const [name, setName] = useState('')
  const [recordVersion, setRecordVersion] = useState('')
  const [sourceUrl, setSourceUrl] = useState('')
  const [kcal, setKcal] = useState('')
  const [protein, setProtein] = useState('')
  const [carbs, setCarbs] = useState('')
  const [fat, setFat] = useState('')
  const [portionLabel, setPortionLabel] = useState('')
  const [gramsPerServing, setGramsPerServing] = useState('')
  const [gramsPerMl, setGramsPerMl] = useState('')
  const [factorSource, setFactorSource] = useState('')
  const [mlFactorSource, setMlFactorSource] = useState('')
  const [reason, setReason] = useState('')
  const [confirmation,setConfirmation] = useState<{command:Command;title:string;description:string} | null>(null)
  const [pending, setPending] = useState<Command | null>(null)
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState('')

  const resetDraft = () => {
    if (busy) return
    setSelected(null); setPending(null); setConfirmation(null); setMessage(''); setReason('')
    setFdcId(''); setRelease(''); setSourceDate(''); setName(''); setRecordVersion(''); setSourceUrl('')
    setKcal(''); setProtein(''); setCarbs(''); setFat(''); setPortionLabel(''); setGramsPerServing(''); setGramsPerMl('')
    setFactorSource(''); setMlFactorSource('')
  }

  const load = (food: CatalogFood) => {
    setSelected(food); setFdcId(String(food.fdcId)); setRelease(food.sourceRelease)
    setSourceDate(food.sourceDate); setName(food.name); setRecordVersion(food.sourceRecordVersion)
    setSourceUrl(food.sourceUrl); setKcal(food.energyKcalPer100g?.toString() ?? '')
    setProtein(food.proteinGPer100g?.toString() ?? '')
    setCarbs(food.carbohydrateGPer100g?.toString() ?? '')
    setFat(food.fatGPer100g?.toString() ?? '')
    const portion = food.portions[0]
    setPortionLabel(portion?.label ?? ''); setGramsPerServing(portion?.gramsPerServing?.toString() ?? '')
    setGramsPerMl(portion?.gramsPerMl?.toString() ?? '')
    setFactorSource(portion?.factorSource ?? '')
    setMlFactorSource(portion?.mlFactorSource ?? '')
    setPending(null); setMessage('')
  }
  const numeric = (raw: string) => raw.trim() ? Number(raw) : null
  const validNutrient = (raw: string) => !raw.trim() || /^\d{1,12}(\.\d{1,6})?$/.test(raw)
  const validFactor = (raw: string) => !raw.trim() || /^\d{1,9}(\.\d{1,9})?$/.test(raw)
  const revision = (): RevisionInput | null => {
    if (!name.trim() || !recordVersion.trim() || ![
      `https://fdc.nal.usda.gov/food-details/${fdcId}/nutrients`,
      `https://api.nal.usda.gov/fdc/v1/food/${fdcId}`,
    ].includes(sourceUrl.trim())
        || ![kcal, protein, carbs, fat].every(validNutrient)
        || ![gramsPerServing, gramsPerMl].every(validFactor)
        || portionLabel.trim() && gramsPerServing && !factorSource.trim()
        || portionLabel.trim() && gramsPerMl && !mlFactorSource.trim()) return null
    return { name: name.trim(), sourceRecordVersion: recordVersion.trim(), sourceUrl: sourceUrl.trim(),
      energyKcalPer100g: numeric(kcal), proteinGPer100g: numeric(protein),
      carbohydrateGPer100g: numeric(carbs), fatGPer100g: numeric(fat),
      portions: portionLabel.trim() ? [{ label: portionLabel.trim(), gramsPerServing: numeric(gramsPerServing),
        gramsPerMl: numeric(gramsPerMl), factorSource: factorSource.trim() || null,
        mlFactorSource: mlFactorSource.trim() || null }] : [] }
  }
  const execute = async (command: Command) => {
    if (busy) return
    setBusy(true); setPending(command); setMessage('')
    try {
      const result = command.kind === 'draft' ? await nutritionCatalogApi.draft(command.body)
        : command.kind === 'revise' ? await nutritionCatalogApi.revise(command.id, command.body)
          : await nutritionCatalogApi.transition(command.id, command.body)
      load(result); setPending(null); setMessage('Đã lưu và ghi audit. Lịch sử Food Log không thay đổi.')
      await client.invalidateQueries({ queryKey: ['admin-nutrition-catalog'] })
      return true
    } catch (error) {
      if (error instanceof ApiError && [403, 404].includes(error.status)) {
        setSelected(null); setPending(null); setConfirmation(null); client.removeQueries({ queryKey: ['admin-nutrition-catalog'] })
        setMessage('Không còn quyền quản lý catalog này.')
      } else if (error instanceof ApiError && error.status === 409) {
        setPending(null); setConfirmation(null); await client.invalidateQueries({ queryKey: ['admin-nutrition-catalog'] })
        setMessage('Nguồn hoặc phiên bản đã đổi. Hãy tải lại và kiểm tra trước khi quyết định mới.')
      } else if (error instanceof ApiError && error.status === 400) {
        setPending(null); setMessage('Dữ liệu chưa hợp lệ; kiểm tra nguồn, nutrient và hệ số quy đổi.')
      } else setMessage('Chưa rõ lệnh đã lưu chưa. Chỉ thử lại cùng nội dung và mã lệnh.')
      return false
    } finally { setBusy(false) }
  }
  const save = () => {
    if (selected && selected.portions.length > 1) {
      setMessage('Bản này có nhiều portion; biểu mẫu một portion không thể giữ đầy đủ provenance. Không tạo revision từ biểu mẫu này.'); return
    }
    const input = revision()
    if (!input || !/^\d+$/.test(fdcId) || !/^\d{4}-\d{2}-\d{2}$/.test(sourceDate) || !release.trim()) {
      setMessage('Cần FDC ID, bản phát hành/ngày nguồn và nutrient/portion có dẫn nguồn hợp lệ.'); return
    }
    const commandKey=crypto.randomUUID()
    const command:Command=selected?{kind:'revise',id:selected.id,body:{expectedVersion:selected.aggregateVersion,revision:input,commandKey}}:{kind:'draft',body:{fdcId:Number(fdcId),sourceRelease:release.trim(),sourceDate,revision:input,commandKey}}
    if(selected?.status==='PUBLISHED') setConfirmation({command,title:'Tạo bản sửa đổi đang công bố?',description:'Bản sửa đổi có hiệu lực cho lần ghi catalog tiếp theo. Nhật ký cũ giữ snapshot. Nội dung và phiên bản đã được cố định cho xác nhận này.'})
    else void execute(command)
  }
  const transition=(action:'PUBLISH'|'RETIRE')=>{
    if(!selected||!reason.trim())return
    setConfirmation({command:{kind:'transition',id:selected.id,body:{action,expectedVersion:selected.aggregateVersion,reason:reason.trim(),commandKey:crypto.randomUUID()}},title:action==='PUBLISH'?'Công bố thực phẩm?':'Ngừng dùng thực phẩm?',description:`${selected.name}. ${foodSourcePresentation(selected).label}. Nhật ký cũ và thông tin nguồn được giữ nguyên.`})
  }
  const field = (label: string, value: string, update: (next: string) => void, locked = false) =>
    <label className="form-field">{label}<input value={value} onChange={(event) => update(event.target.value)} disabled={busy || locked} /></label>

  if (query.isError && query.error instanceof ApiError && [401,403].includes(query.error.status)) return <QueryErrorPanel title="Không thể mở danh mục thực phẩm" error={query.error} />
  return <section className="page-stack">
    <header className="page-header"><h1>Danh mục thực phẩm</h1>
    <p>Quản lý thực phẩm, nguồn khai báo và lịch sử phiên bản. Dữ liệu kiểm thử hoặc nguồn mâu thuẫn được đánh dấu riêng. Dinh dưỡng tính trên 100 g; thiếu dữ liệu không phải 0.</p></header>
    {message ? <p role="alert">{message}</p> : null}
    {pending && !busy ? <button onClick={() => void execute(pending)}>Thử lại cùng lệnh</button> : null}
    {query.isPending ? <p>Đang tải catalog…</p> : null}
    {query.isError ? <QueryErrorPanel title="Không tải được danh mục thực phẩm" error={query.error} onRetry={() => void query.refetch()} /> : null}
    {query.data?.items.length === 0 ? <p>Chưa có thực phẩm catalog.</p> : null}
    <div className="toolbar"><label className="toolbar-group">Tìm thực phẩm hoặc FDC ID<input type="search" value={search} onChange={e=>{setSearch(e.target.value);setPage(0)}} /></label><label className="toolbar-group">Trạng thái<select value={status} onChange={e=>{setStatus(e.target.value);setPage(0)}}><option value="">Tất cả</option><option value="DRAFT">Bản nháp</option><option value="PUBLISHED">Đã công bố</option><option value="RETIRED">Ngừng dùng</option></select></label></div>
    <div className="surface table-surface"><div className="table-summary"><strong>{query.data?.total ?? 'Chưa có dữ liệu'} thực phẩm</strong><button className="button-secondary" disabled={busy} onClick={resetDraft}>Tạo bản nháp mới</button></div><div className="table-scroll" role="region" aria-label="Danh mục thực phẩm" tabIndex={0}><table><thead><tr><th>Thực phẩm</th><th>Trạng thái</th><th>Nguồn</th><th>Phiên bản</th><th>Quản lý</th></tr></thead><tbody>{query.data?.items.map(food => <tr key={food.id}><td><strong>{food.name}</strong></td><td><span className={`status-badge status-badge--${food.status.toLowerCase()}`}>{foodStatusLabels[food.status]}</span></td><td><span>{foodSourcePresentation(food).label}</span><small className="cell-detail">{formatAdminDate(food.sourceDate, 'Chưa có ngày nguồn', true)}</small><TechnicalDetails title="Thông tin nguồn" items={[{ label: 'Mã FDC khai báo', value: String(food.fdcId) }, { label: 'Nguồn gốc khai báo', value: food.sourceName }, { label: 'Bản phát hành nguồn', value: food.sourceRelease }, { label: 'Phiên bản bản ghi nguồn', value: food.sourceRecordVersion }, { label: 'URL khai báo', value: food.sourceUrl }]} /></td><td>Bản sửa đổi {food.revisionNumber}</td><td><button className="button-secondary" disabled={busy} onClick={() => load(food)}>Xem và tạo bản sửa đổi</button></td></tr>)}</tbody></table></div>{query.data && query.data.totalPages > 1 && <div className="pagination"><button className="button-secondary" disabled={!page} onClick={()=>setPage(page-1)}>Trang trước</button><span>Trang {page+1} / {query.data.totalPages}</span><button className="button-secondary" disabled={page+1>=query.data.totalPages} onClick={()=>setPage(page+1)}>Trang sau</button></div>}</div>
    {selected && <section className="surface"><h2>Dữ liệu đã lưu: {selected.name}</h2><p>{foodSourcePresentation(selected).label}</p>
      <dl className="details-list"><div><dt>Năng lượng / 100 g</dt><dd>{formatOptionalNumber(selected.energyKcalPer100g, 'kcal')}</dd></div><div><dt>Đạm / 100 g</dt><dd>{formatOptionalNumber(selected.proteinGPer100g, 'g')}</dd></div><div><dt>Carbohydrate / 100 g</dt><dd>{formatOptionalNumber(selected.carbohydrateGPer100g, 'g')}</dd></div><div><dt>Chất béo / 100 g</dt><dd>{formatOptionalNumber(selected.fatGPer100g, 'g')}</dd></div></dl>
      <p>Bản sửa đổi {selected.revisionNumber} · Phiên bản kiểm soát {selected.aggregateVersion}</p></section>}
    <div className="surface page-stack">
      <h2>{selected ? `Bản sửa đổi mới cho ${selected.name}` : 'Tạo thực phẩm theo nguồn khai báo'}</h2>
      {selected ? <button disabled={busy} onClick={resetDraft}>Tạo thực phẩm khác</button> : null}
      <h3>Thông tin nguồn khai báo</h3><div className="form-grid">
      {field('FDC ID', fdcId, setFdcId, Boolean(selected))}
      {field('Bản phát hành nguồn', release, setRelease, Boolean(selected))}
      {field('Ngày nguồn YYYY-MM-DD', sourceDate, setSourceDate, Boolean(selected))}
      {field('Tên thực phẩm', name, setName)}
      {field('Phiên bản bản ghi nguồn', recordVersion, setRecordVersion)}
      {field('URL bản ghi FoodData Central', sourceUrl, setSourceUrl)}
      </div><h3>Dinh dưỡng trên 100 g</h3><div className="form-grid">
      {field('Kcal trên 100 g; để trống nếu chưa biết', kcal, setKcal)}
      {field('Protein g trên 100 g; để trống nếu chưa biết', protein, setProtein)}
      {field('Carbohydrate g trên 100 g; để trống nếu chưa biết', carbs, setCarbs)}
      {field('Fat g trên 100 g; để trống nếu chưa biết', fat, setFat)}
      </div><h3>Khẩu phần và bằng chứng quy đổi (tùy chọn)</h3><div className="form-grid">
      {field('Tên khẩu phần', portionLabel, setPortionLabel)}
      {field('Gram mỗi khẩu phần có dẫn nguồn', gramsPerServing, setGramsPerServing)}
      {field('Gram mỗi ml có bằng chứng riêng', gramsPerMl, setGramsPerMl)}
      {field('Nguồn hệ số', factorSource, setFactorSource)}
      {field('Nguồn riêng cho gram/ml', mlFactorSource, setMlFactorSource)}
      </div><button disabled={busy || selected?.status === 'RETIRED'} onClick={save}>{selected ? 'Tạo bản sửa đổi có kiểm toán' : 'Tạo bản nháp'}</button>
      {selected ? <>
        {field('Lý do công bố / ngừng dùng', reason, setReason)}
        {selected.status === 'DRAFT' ? <button disabled={busy || !reason.trim()} onClick={() => transition('PUBLISH')}>Công bố</button> : null}
        {selected.status === 'PUBLISHED' ? <button disabled={busy || !reason.trim()} onClick={() => transition('RETIRE')}>Ngừng dùng</button> : null}
      </> : null}
    </div>
    <ConfirmationDialog open={!!confirmation} title={confirmation?.title??'Xác nhận thay đổi'} description={confirmation?.description??''} busy={busy} confirmLabel="Xác nhận" onCancel={()=>setConfirmation(null)} onConfirm={()=>{if(confirmation&&!busy) void execute(confirmation.command).then(saved=>{if(saved)setConfirmation(null)})}}>
      {message&&<p role="alert">{message}</p>}
    </ConfirmationDialog>
  </section>
}
