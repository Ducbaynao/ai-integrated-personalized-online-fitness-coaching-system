import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { beforeEach, expect, it, vi } from 'vitest'
import { ExerciseMediaPanel } from './ExerciseMediaPanel.tsx'
import { exerciseMediaApi } from '../../services/exerciseApi.ts'
import { ApiError } from '../../services/apiClient.ts'
import { createExerciseDetail } from '../../test/exerciseTestData.ts'
vi.mock('../../services/exerciseApi.ts', () => ({
  exerciseMediaApi: { list: vi.fn(), upload: vi.fn(), remove: vi.fn() },
  exerciseQueryKeys: { all: ['exercises'], detail: (id: string) => ['exercises', id] },
  getAdminExerciseDetail: vi.fn(),
}))
beforeEach(() => {
  vi.restoreAllMocks(); vi.resetAllMocks()
  vi.stubGlobal('URL', { createObjectURL: vi.fn(() => 'blob:test'), revokeObjectURL: vi.fn() })
  vi.mocked(exerciseMediaApi.list).mockResolvedValue([])
})
it('retries an uncertain upload with its original optimistic identity even after a newer detail arrives', async () => {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  const exercise = createExerciseDetail({ status: 'DRAFT', version: 0 })
  const file = new File(['png fixture'], 'fixture.png', { type: 'image/png' })
  vi.mocked(exerciseMediaApi.upload).mockRejectedValue(new ApiError(0, 'NETWORK_ERROR'))
  const tree = (version: number) => <QueryClientProvider client={client}><ExerciseMediaPanel exercise={{...exercise,version}} initialFile={file} /></QueryClientProvider>
  const view = render(tree(0))
  const send = await screen.findByRole('button', { name:'Tải lên và lưu ảnh' })
  await waitFor(() => expect(send).toBeEnabled())
  fireEvent.click(send)
  await screen.findByText(/Chưa xác định máy chủ đã lưu hay chưa/)
  view.rerender(tree(1))
  fireEvent.click(screen.getByRole('button',{name:'Tải lên và lưu ảnh'}))
  await waitFor(() => expect(exerciseMediaApi.upload).toHaveBeenCalledTimes(2))
  for (const args of vi.mocked(exerciseMediaApi.upload).mock.calls) expect(args.slice(0,4)).toEqual([exercise.id, exercise.variations[0].id, 0, file])
})
it('reports committed upload separately from failed readback without offering a duplicate mutation', async () => {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  vi.spyOn(client,'invalidateQueries').mockRejectedValueOnce(new ApiError(503,'READBACK_ERROR'))
  vi.mocked(exerciseMediaApi.upload).mockResolvedValue(undefined)
  render(<QueryClientProvider client={client}><ExerciseMediaPanel exercise={createExerciseDetail({status:'DRAFT'})} initialFile={new File(['png'],'a.png',{type:'image/png'})} /></QueryClientProvider>)
  const send = await screen.findByRole('button',{name:'Tải lên và lưu ảnh'})
  await waitFor(() => expect(send).toBeEnabled()); fireEvent.click(send)
  await screen.findByText(/Ảnh đã được lưu\/gỡ nhưng chưa làm mới dữ liệu/)
  expect(screen.getByRole('button',{name:'Tải lên và lưu ảnh'})).toBeDisabled()
  fireEvent.click(screen.getByRole('button',{name:'Tải lại tư liệu'}))
  expect(exerciseMediaApi.upload).toHaveBeenCalledTimes(1)
})
