import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Link, useSearchParams } from 'react-router-dom'
import { dataCorrectionApi } from '../../services/supportModerationAuditApi.ts'
import { StatePanel } from '../../components/StatePanel.tsx'
import { ManagedDialog } from '../../components/ManagedDialog.tsx'
import { JsonDetail } from '../../components/JsonDetail.tsx'
import type { DataCorrection } from '../../types/supportModerationAudit.ts'
export function DataCorrectionListPage() {
  const [params, setParams] = useSearchParams()
  const page = Math.max(0, Number(params.get('page')) || 0),
    supportCaseId = params.get('supportCaseId') ?? '',
    targetType = params.get('targetType') ?? ''
  const [selected, setSelected] = useState<DataCorrection | null>(null)
  const query = useQuery({
    queryKey: ['data-corrections', page, supportCaseId, targetType],
    queryFn: () =>
      dataCorrectionApi.getCorrections({
        page,
        size: 15,
        supportCaseId: supportCaseId || undefined,
        targetType: targetType || undefined,
      }),
    retry: false,
  })
  const change = (key: string, value: string) => {
    const next = new URLSearchParams(params)
    next.set(key, value)
    if (key !== 'page') next.set('page', '0')
    setParams(next)
  }
  return (
    <section className="page-stack">
      <header className="page-header section-header-row">
        <div>
          <h1>Hiệu chỉnh dữ liệu</h1>
          <p>
            Lịch sử thay đổi qua phiếu hỗ trợ, quyền truy cập theo phạm vi và
            xác thực.
          </p>
        </div>
        <Link className="button-link" to="/data-corrections/new">
          Tạo hiệu chỉnh
        </Link>
      </header>
      <div className="toolbar">
        <label className="toolbar-group">
          Mã phiếu hỗ trợ
          <input
            value={supportCaseId}
            onChange={(e) => change('supportCaseId', e.target.value)}
          />
        </label>
        <label className="toolbar-group">
          Loại dữ liệu
          <select
            value={targetType}
            onChange={(e) => change('targetType', e.target.value)}
          >
            <option value="">Tất cả</option>
            <option value="MEASUREMENT">Số đo</option>
            <option value="USER_PROFILE">Hồ sơ người dùng</option>
          </select>
        </label>
        <button
          className="button-secondary"
          onClick={() => void query.refetch()}
        >
          Làm mới
        </button>
      </div>
      {query.isPending ? (
        <StatePanel title="Đang tải lịch sử hiệu chỉnh…" />
      ) : query.isError ? (
        <StatePanel
          title="Không thể tải lịch sử hiệu chỉnh"
          tone="danger"
          action={<button onClick={() => void query.refetch()}>Thử lại</button>}
        />
      ) : !query.data.content.length ? (
        <StatePanel
          title="Chưa có hiệu chỉnh phù hợp"
          description="Mở phiếu hỗ trợ và xác định phạm vi trước khi thực hiện hiệu chỉnh."
        />
      ) : (
        <div className="surface table-surface">
          <div
            className="table-scroll"
            role="region"
            aria-label="Lịch sử hiệu chỉnh"
            tabIndex={0}
          >
            <table>
              <thead>
                <tr>
                  <th>Loại dữ liệu</th>
                  <th>Phiếu hỗ trợ</th>
                  <th>Người thực hiện</th>
                  <th>Thời gian</th>
                  <th>Chi tiết</th>
                </tr>
              </thead>
              <tbody>
                {query.data.content.map((c) => (
                  <tr key={c.id}>
                    <td>
                      {c.targetType === 'MEASUREMENT'
                        ? 'Số đo'
                        : 'Hồ sơ người dùng'}
                      <small className="cell-detail" title={c.targetId}>
                        {c.targetId.slice(0, 8)}
                      </small>
                    </td>
                    <td>
                      <Link to={`/support-cases/${c.supportCaseId}`}>
                        {c.caseNumber ?? c.supportCaseId.slice(0, 8)}
                      </Link>
                    </td>
                    <td>{c.appliedByName ?? 'Chưa có tên'}</td>
                    <td>
                      {new Date(c.appliedAt ?? c.createdAt).toLocaleString(
                        'vi-VN',
                      )}
                    </td>
                    <td>
                      <button
                        className="button-secondary"
                        onClick={() => setSelected(c)}
                      >
                        Xem trước / sau
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="pagination">
            <button
              className="button-secondary"
              disabled={!page}
              onClick={() => change('page', String(page - 1))}
            >
              Trang trước
            </button>
            <span>
              Trang {page + 1} / {query.data.totalPages}
            </span>
            <button
              className="button-secondary"
              disabled={page + 1 >= query.data.totalPages}
              onClick={() => change('page', String(page + 1))}
            >
              Trang sau
            </button>
          </div>
        </div>
      )}
      {selected && (
        <ManagedDialog
          className="dialog-backdrop"
          role="dialog"
          aria-modal="true"
          aria-label="Chi tiết hiệu chỉnh"
        >
          <div className="confirmation-dialog">
            <h2>Chi tiết hiệu chỉnh</h2>
            <h3>Trước thay đổi</h3>
            <JsonDetail value={selected.beforeDataJson} />
            <h3>Sau thay đổi</h3>
            <JsonDetail value={selected.appliedDataJson} />
            <h3>Kết quả xác thực</h3>
            <JsonDetail value={selected.validationResultJson} />
            <div className="dialog-actions">
              <button
                className="button-secondary"
                onClick={() => setSelected(null)}
              >
                Đóng
              </button>
            </div>
          </div>
        </ManagedDialog>
      )}
    </section>
  )
}
