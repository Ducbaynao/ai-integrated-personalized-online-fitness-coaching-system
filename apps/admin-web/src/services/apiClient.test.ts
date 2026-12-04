import { beforeEach, describe, expect, it, vi } from 'vitest'
import { ApiError, apiRequest } from './apiClient.ts'
import { writeSession } from './sessionStorage.ts'
import { createTokenPair } from '../test/testData.ts'

describe('apiRequest', () => {
  beforeEach(() => {
    vi.unstubAllGlobals()
  })

  it.each([200, 204])('accepts an explicitly bodyless success %i without parsing JSON', async (status) => {
    const fetchMock = vi.fn().mockResolvedValue(new Response(null, { status }))
    vi.stubGlobal('fetch', fetchMock)
    await expect(apiRequest<void>('/command', { method: 'POST', responseType: 'void' })).resolves.toBeUndefined()
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })

  it.each([new Response(null, { status: 200 }), new Response(null, { status: 204 }), new Response('{broken')])(
    'rejects missing/malformed JSON from a JSON-required endpoint without retry', async (response) => {
      const fetchMock = vi.fn().mockResolvedValue(response)
      vi.stubGlobal('fetch', fetchMock)
      await expect(apiRequest('/required')).rejects.toMatchObject({ errorCode: 'INVALID_RESPONSE' })
      expect(fetchMock).toHaveBeenCalledTimes(1)
    },
  )

  it('reads required JSON and preserves the explicit optional-204 contract', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValueOnce(Response.json({ ok: true }))
      .mockResolvedValueOnce(new Response(null, { status: 204 })))
    await expect(apiRequest('/required')).resolves.toEqual({ ok: true })
    await expect(apiRequest('/active', { responseType: 'optional-json' })).resolves.toBeUndefined()
  })

  it('does not turn an error response into a void success', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(Response.json({ errorCode: 'ACCESS_DENIED' }, { status: 403 })))
    await expect(apiRequest<void>('/command', { responseType: 'void' })).rejects.toMatchObject({ status: 403, errorCode: 'ACCESS_DENIED' })
  })

  it('uses a single refresh request for concurrent 401 responses', async () => {
    writeSession(createTokenPair())
    let protectedRequests = 0
    let refreshRequests = 0

    const fetchMock = vi.fn(async (input: string | URL | Request) => {
      const url = input.toString()
      if (url.endsWith('/auth/token-refreshes')) {
        refreshRequests += 1
        return Response.json({
          ...createTokenPair(),
          accessToken: 'new-access-token-with-sufficient-length',
        })
      }

      protectedRequests += 1
      if (protectedRequests <= 2) {
        return Response.json(
          { errorCode: 'SESSION_EXPIRED', message: 'sensitive backend message' },
          { status: 401 },
        )
      }
      return Response.json({ ok: true })
    })
    vi.stubGlobal('fetch', fetchMock)

    await expect(
      Promise.all([apiRequest('/protected/one'), apiRequest('/protected/two')]),
    ).resolves.toEqual([{ ok: true }, { ok: true }])
    expect(refreshRequests).toBe(1)
  })

  it('keeps stable field/code metadata but discards raw backend field messages', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(Response.json({
      errorCode: 'VALIDATION_FAILED',
      message: 'raw form message',
      fieldErrors: [{ field: 'code', code: 'NotBlank', message: 'raw field message' }],
    }, { status: 400 })))

    const error = await apiRequest('/invalid').catch((reason: unknown) => reason)

    expect(error).toBeInstanceOf(ApiError)
    expect((error as ApiError).fieldErrors).toEqual([{ field: 'code', code: 'NotBlank' }])
    expect(JSON.stringify(error)).not.toContain('raw field message')
    expect(JSON.stringify(error)).not.toContain('raw form message')
  })
})
