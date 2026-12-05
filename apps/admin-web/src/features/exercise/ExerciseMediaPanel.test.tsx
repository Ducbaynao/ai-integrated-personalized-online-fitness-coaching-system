import { describe, expect, it } from 'vitest'
import { imageFileError, EXERCISE_IMAGE_MAX_BYTES } from './exerciseImageValidation.ts'
describe('exercise image input validation', () => {
  it('does not accept extension-only spoof, empty files, GIF or oversized images', () => {
    expect(imageFileError(new File(['x'], 'fake.png', { type: 'text/plain' }))).toBeTruthy()
    expect(imageFileError(new File([], 'empty.png', { type: 'image/png' }))).toBeTruthy()
    expect(imageFileError(new File(['GIF89a'], 'moving.gif', { type: 'image/gif' }))).toBeTruthy()
    expect(imageFileError(new File([new Uint8Array(EXERCISE_IMAGE_MAX_BYTES + 1)], 'large.png', { type: 'image/png' }))).toBeTruthy()
    expect(imageFileError(new File(['x'], 'demo.jpg', { type: 'image/jpeg' }))).toBeUndefined()
  })
})
