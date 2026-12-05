import { StatePanel } from './components/StatePanel.tsx'
import { Link } from 'react-router-dom'
import { DataCorrectionEditorPage } from './features/data-correction/DataCorrectionEditorPage.tsx'
import { Navigate, Route, Routes } from 'react-router-dom'
import { OperationsPage } from './features/operations/OperationsPage.tsx'
import { ConfigurationPage } from './features/ai/ConfigurationPage.tsx'
import { AdminLayout } from './components/AdminLayout.tsx'
import { DashboardPage } from './features/dashboard/DashboardPage.tsx'
import { AuthProvider } from './features/auth/AuthContext.tsx'
import { LoginPage } from './features/auth/LoginPage.tsx'
import { ProtectedRoute } from './features/auth/ProtectedRoute.tsx'
import { ExerciseDetailPage } from './features/exercise/ExerciseDetailPage.tsx'
import { ExerciseCreatePage, ExerciseEditPage } from './features/exercise/ExerciseDraftPages.tsx'
import { ExerciseListPage } from './features/exercise/ExerciseListPage.tsx'
import { NutritionCatalogPage } from './features/nutrition/NutritionCatalogPage.tsx'
import { KnowledgeListPage } from './features/knowledge/KnowledgeListPage.tsx'
import { KnowledgeDetailPage } from './features/knowledge/KnowledgeDetailPage.tsx'
import { AiOperationsPage } from './features/ai/AiOperationsPage.tsx'
import { AiRunDetailPage } from './features/ai/AiRunDetailPage.tsx'
import { TrainerApplicationListPage } from './features/trainer-applications/TrainerApplicationListPage.tsx'
import { TrainerApplicationDetailPage } from './features/trainer-applications/TrainerApplicationDetailPage.tsx'
import { UserListPage } from './features/users/UserListPage.tsx'
import { UserDetailPage } from './features/users/UserDetailPage.tsx'
import { SupportCaseListPage } from './features/support/SupportCaseListPage.tsx'
import { SupportCaseDetailPage } from './features/support/SupportCaseDetailPage.tsx'
import { ModerationCaseListPage } from './features/moderation/ModerationCaseListPage.tsx'
import { ModerationCaseDetailPage } from './features/moderation/ModerationCaseDetailPage.tsx'
import { PrivilegedAccessPage } from './features/privileged-access/PrivilegedAccessPage.tsx'
import { DataCorrectionListPage } from './features/data-correction/DataCorrectionListPage.tsx'
import { AuditLogListPage } from './features/audit/AuditLogListPage.tsx'

function App() {
  return (
    <AuthProvider>
      <Routes>
        <Route path="/login" element={<LoginPage />} />
        <Route
          element={
            <ProtectedRoute>
              <AdminLayout />
            </ProtectedRoute>
          }
        >
          <Route path="operations" element={<Navigate to="/operations/jobs" replace />} />
          <Route path="operations/:kind" element={<ProtectedRoute permission="SYSTEM_CONFIG_MANAGE"><OperationsPage /></ProtectedRoute>} />
          <Route path="data-corrections/new" element={<ProtectedRoute permission="DATA_CORRECTION_EXECUTE"><DataCorrectionEditorPage /></ProtectedRoute>} />
          <Route path="configuration" element={<ProtectedRoute permission="SYSTEM_CONFIG_MANAGE"><ConfigurationPage /></ProtectedRoute>} />
          <Route index element={<DashboardPage />} />
          <Route
            path="exercises"
            element={
              <ProtectedRoute permission="CATALOG_MANAGE">
                <ExerciseListPage />
              </ProtectedRoute>
            }
          />
          <Route
            path="nutrition/catalog"
            element={
              <ProtectedRoute permission="CATALOG_MANAGE">
                <NutritionCatalogPage />
              </ProtectedRoute>
            }
          />
          <Route
            path="exercises/new"
            element={
              <ProtectedRoute permission="CATALOG_MANAGE">
                <ExerciseCreatePage />
              </ProtectedRoute>
            }
          />
          <Route
            path="exercises/:exerciseId/edit"
            element={
              <ProtectedRoute permission="CATALOG_MANAGE">
                <ExerciseEditPage />
              </ProtectedRoute>
            }
          />
          <Route
            path="exercises/:exerciseId"
            element={
              <ProtectedRoute permission="CATALOG_MANAGE">
                <ExerciseDetailPage />
              </ProtectedRoute>
            }
          />
          <Route
            path="knowledge"
            element={
              <ProtectedRoute>
                <KnowledgeListPage />
              </ProtectedRoute>
            }
          />
          <Route
            path="knowledge/:documentId"
            element={
              <ProtectedRoute>
                <KnowledgeDetailPage />
              </ProtectedRoute>
            }
          />
          <Route
            path="ai/operations"
            element={
              <ProtectedRoute>
                <AiOperationsPage />
              </ProtectedRoute>
            }
          />
          <Route
            path="ai/runs/:runId"
            element={
              <ProtectedRoute>
                <AiRunDetailPage />
              </ProtectedRoute>
            }
          />
          <Route
            path="trainer-applications"
            element={
              <ProtectedRoute permission="TRAINER_VERIFY">
                <TrainerApplicationListPage />
              </ProtectedRoute>
            }
          />
          <Route
            path="trainer-applications/:applicationId"
            element={
              <ProtectedRoute permission="TRAINER_VERIFY">
                <TrainerApplicationDetailPage />
              </ProtectedRoute>
            }
          />
          <Route
            path="users"
            element={
              <ProtectedRoute>
                <UserListPage />
              </ProtectedRoute>
            }
          />
          <Route
            path="users/:userId"
            element={
              <ProtectedRoute>
                <UserDetailPage />
              </ProtectedRoute>
            }
          />
          <Route
            path="support-cases"
            element={
              <ProtectedRoute permission="SUPPORT_MANAGE">
                <SupportCaseListPage />
              </ProtectedRoute>
            }
          />
          <Route
            path="support-cases/:caseId"
            element={
              <ProtectedRoute permission="SUPPORT_MANAGE">
                <SupportCaseDetailPage />
              </ProtectedRoute>
            }
          />
          <Route
            path="moderation-cases"
            element={
              <ProtectedRoute permission="MODERATION_MANAGE">
                <ModerationCaseListPage />
              </ProtectedRoute>
            }
          />
          <Route
            path="moderation-cases/:caseId"
            element={
              <ProtectedRoute permission="MODERATION_MANAGE">
                <ModerationCaseDetailPage />
              </ProtectedRoute>
            }
          />
          <Route
            path="privileged-access"
            element={
              <ProtectedRoute permission="PRIVILEGED_ACCESS_MANAGE">
                <PrivilegedAccessPage />
              </ProtectedRoute>
            }
          />
          <Route
            path="data-corrections"
            element={
              <ProtectedRoute permission="DATA_CORRECTION_EXECUTE">
                <DataCorrectionListPage />
              </ProtectedRoute>
            }
          />
          <Route
            path="audit-logs"
            element={
              <ProtectedRoute permission="AUDIT_VIEW">
                <AuditLogListPage />
              </ProtectedRoute>
            }
          />
        </Route>
        <Route path="*" element={<StatePanel title="Không tìm thấy trang" description="Đường dẫn không tồn tại. Hãy quay về trang tổng quan để tiếp tục." action={<Link to="/">Về trang tổng quan</Link>} />} />
      </Routes>
    </AuthProvider>
  )
}

export default App
