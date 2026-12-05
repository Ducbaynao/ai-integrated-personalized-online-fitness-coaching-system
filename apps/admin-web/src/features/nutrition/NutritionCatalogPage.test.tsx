import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { fireEvent, render, screen } from '@testing-library/react'
import { expect, it, vi } from 'vitest'
import { NutritionCatalogPage } from './NutritionCatalogPage.tsx'
import { nutritionCatalogApi, type CatalogFood } from '../../services/nutritionCatalogApi.ts'
vi.mock('../../services/nutritionCatalogApi.ts', () => ({ nutritionCatalogApi: { page: vi.fn() } }))
it('starts a fresh draft without carrying provenance or nutrient values from the selected food', async () => {
 const food: CatalogFood = { id:'fixture-1',fdcId:123,dataType:'Foundation',sourceName:'USDA',sourceRelease:'Fixture',sourceDate:'2026-12-03',status:'PUBLISHED',aggregateVersion:1,revisionId:'revision-1',revisionNumber:1,name:'Fixture food',energyKcalPer100g:null,proteinGPer100g:0,carbohydrateGPer100g:null,fatGPer100g:null,sourceRecordVersion:'Fixture-v1',sourceUrl:'https://fdc.nal.usda.gov/food-details/123/nutrients',portions:[] }
 vi.mocked(nutritionCatalogApi.page).mockResolvedValue({items:[food],total:1,totalPages:1,page:0,size:20})
 render(<QueryClientProvider client={new QueryClient({defaultOptions:{queries:{retry:false}}})}><NutritionCatalogPage /></QueryClientProvider>)
 fireEvent.click(await screen.findByRole('button',{name:'Xem và tạo bản sửa đổi'}))
 expect(screen.getByLabelText('FDC ID')).toHaveValue('123')
 expect(screen.getByLabelText('Kcal trên 100 g; để trống nếu chưa biết')).toHaveValue('')
 expect(screen.getByLabelText('Protein g trên 100 g; để trống nếu chưa biết')).toHaveValue('0')
 fireEvent.click(screen.getByRole('button',{name:'Tạo bản nháp mới'}))
 expect(screen.getByLabelText('FDC ID')).toHaveValue('')
 expect(screen.getByLabelText('FDC ID')).toBeEnabled()
 expect(screen.getByLabelText('Tên thực phẩm')).toHaveValue('')
 expect(screen.getByLabelText('URL bản ghi FoodData Central')).toHaveValue('')
 expect(screen.getByLabelText('Protein g trên 100 g; để trống nếu chưa biết')).toHaveValue('')
})
