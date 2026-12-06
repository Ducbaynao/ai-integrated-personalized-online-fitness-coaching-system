export type ExerciseLifecycleStatus = 'DRAFT' | 'ACTIVE' | 'ARCHIVED'
export type ExerciseDifficulty = 'BEGINNER' | 'INTERMEDIATE' | 'ADVANCED'
export type ExerciseMovementPattern =
  | 'SQUAT'
  | 'HINGE'
  | 'LUNGE'
  | 'PUSH'
  | 'PULL'
  | 'CARRY'
  | 'ROTATION'
  | 'CORE_STABILITY'
  | 'LOCOMOTION'
  | 'ISOLATION'
  | 'MOBILITY'
  | 'BALANCE'
export type MuscleInvolvement = 'PRIMARY' | 'SECONDARY' | 'STABILIZER'
export type EquipmentRequirement = 'REQUIRED' | 'OPTIONAL' | 'ALTERNATIVE'

export interface CatalogOption {
  code: string
  name: string
}

export interface MuscleGroupOption extends CatalogOption {
  parentCode: string | null
}

export interface AdminExerciseFormMetadata {
  categories: CatalogOption[]
  muscleGroups: MuscleGroupOption[]
  equipment: CatalogOption[]
  tags: CatalogOption[]
  difficulties: ExerciseDifficulty[]
  movementPatterns: CatalogOption[]
}

export interface AdminExerciseSummary {
  id: string
  code: string
  name: string
  categoryCode: string | null
  difficulty: ExerciseDifficulty | null
  movementPattern: ExerciseMovementPattern | null
  status: ExerciseLifecycleStatus
  version: number
  canonicalReplacementId: string | null
  muscleGroupCodes: string[]
  equipmentCodes: string[]
  thumbnailMediaId?: string | null
  mediaAvailable: boolean
  variationCount: number
  updatedAt: string
}

export interface AdminExercisePage {
  items: AdminExerciseSummary[]
  page: number
  size: number
  totalItems: number
  totalPages: number
}

export interface AdminExerciseVariation {
  id: string
  code: string
  name: string
  description: string | null
  instructions: string | null
  difficulty: ExerciseDifficulty | null
  defaultVariation: boolean
  active: boolean
  muscles: Array<{
    muscleGroupCode: string
    involvement: MuscleInvolvement
  }>
  equipment: Array<{
    equipmentCode: string
    requirement: EquipmentRequirement
  }>
}

export interface AdminExerciseDetail {
  id: string
  code: string
  name: string
  categoryCode: string | null
  description: string | null
  instructions: string | null
  difficulty: ExerciseDifficulty | null
  movementPattern: string | null
  unilateral: boolean
  status: ExerciseLifecycleStatus
  version: number
  canonicalReplacementId: string | null
  tagCodes: string[]
  variations: AdminExerciseVariation[]
  createdAt: string
  updatedAt: string
}

export interface ExerciseSearchParams {
  query?: string
  status?: ExerciseLifecycleStatus
  page: number
  size: number
}

export interface AdminExerciseMuscleInput {
  muscleGroupCode: string
  involvement: MuscleInvolvement
}

export interface AdminExerciseEquipmentInput {
  equipmentCode: string
  requirement: EquipmentRequirement
}

export interface AdminExerciseVariationInput {
  code: string
  name: string
  description: string | null
  instructions: string | null
  difficulty: ExerciseDifficulty | null
  defaultVariation: boolean
  active: boolean
  muscles: AdminExerciseMuscleInput[]
  equipment: AdminExerciseEquipmentInput[]
}

export interface AdminExerciseDraftRequest {
  code: string
  name: string
  categoryCode: string | null
  description: string | null
  instructions: string | null
  difficulty: ExerciseDifficulty | null
  movementPattern: ExerciseMovementPattern | null
  unilateral: boolean
  tagCodes: string[]
  variations: AdminExerciseVariationInput[]
}

export interface UpdateAdminExerciseRequest {
  expectedVersion: number
  exercise: AdminExerciseDraftRequest
}

export interface ExerciseVersionRequest {
  expectedVersion: number
}

export interface ArchiveExerciseRequest extends ExerciseVersionRequest {
  reason: string
}

export interface CanonicalReplacementRequest extends ExerciseVersionRequest {
  targetExerciseId: string | null
  reason: string
}

export interface CanonicalReplacementExerciseReference {
  id: string
  code: string
  name: string
  status: ExerciseLifecycleStatus
}

export interface CanonicalReplacementPreview {
  sourceExercise: CanonicalReplacementExerciseReference
  expectedVersion: number
  currentTarget: CanonicalReplacementExerciseReference | null
  usageImpact: {
    availability: 'NOT_AVAILABLE'
    count: number | null
  }
}

export interface AdminExerciseMedia {
  mediaId: string
  variationId: string
  variationName: string
  filename: string | null
  contentType: string
  sizeBytes: number | null
  scanStatus: string
}
