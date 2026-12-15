import { StatePanel } from './components/StatePanel.tsx'
import { Link } from 'react-router-dom'
import { Route, Routes } from 'react-router-dom'
import { AdminLayout } from './components/AdminLayout.tsx'
import { DashboardPage } from './features/dashboard/DashboardPage.tsx'
import { AuthProvider } from './features/auth/AuthContext.tsx'
import { LoginPage } from './features/auth/LoginPage.tsx'
import { ProtectedRoute } from './features/auth/ProtectedRoute.tsx'
import { ExerciseDetailPage } from './features/exercise/ExerciseDetailPage.tsx'
import { ExerciseCreatePage, ExerciseEditPage } from './features/exercise/ExerciseDraftPages.tsx'
import { ExerciseListPage } from './features/exercise/ExerciseListPage.tsx'
import { KnowledgeListPage } from './features/knowledge/KnowledgeListPage.tsx'
import { KnowledgeDetailPage } from './features/knowledge/KnowledgeDetailPage.tsx'
import { TrainerApplicationListPage } from './features/trainer-applications/TrainerApplicationListPage.tsx'
import { TrainerApplicationDetailPage } from './features/trainer-applications/TrainerApplicationDetailPage.tsx'
import { UserListPage } from './features/users/UserListPage.tsx'
import { UserDetailPage } from './features/users/UserDetailPage.tsx'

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
          <Route path="*" element={<StatePanel title="Không tìm thấy trang" description="Đường dẫn không tồn tại. Hãy quay về trang tổng quan để tiếp tục." action={<Link to="/">Về trang tổng quan</Link>} />} />
        </Route>
      </Routes>
    </AuthProvider>
  )
}

export default App
