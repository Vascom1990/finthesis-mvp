import { describe, expect, it, vi } from 'vitest'
import { ApiError, errorResponse, withApiErrors } from './http-errors'

describe('ApiError', () => {
  it('carries status and detail', () => {
    const err = new ApiError(404, "No data found for 'NOPE'.")
    expect(err.status).toBe(404)
    expect(err.detail).toBe("No data found for 'NOPE'.")
  })
})

describe('errorResponse', () => {
  it('builds a FastAPI-HTTPException-shaped {detail} body with the given status', async () => {
    const response = errorResponse(422, 'bad input')
    expect(response.status).toBe(422)
    expect(await response.json()).toEqual({ detail: 'bad input' })
  })
})

describe('withApiErrors', () => {
  it('maps a thrown ApiError to its status + {detail} response', async () => {
    const response = await withApiErrors(async () => {
      throw new ApiError(404, "No data found for 'NOPE'.")
    })
    expect(response.status).toBe(404)
    expect(await response.json()).toEqual({ detail: "No data found for 'NOPE'." })
  })

  it('maps any other thrown error to a generic 500 (never an uncaught 500 leak)', async () => {
    const consoleSpy = vi.spyOn(console, 'error').mockImplementation(() => {})
    const response = await withApiErrors(async () => {
      throw new Error('boom')
    })
    expect(response.status).toBe(500)
    expect(await response.json()).toEqual({ detail: 'Internal server error' })
    consoleSpy.mockRestore()
  })

  it('passes through the handler response when nothing is thrown', async () => {
    const response = await withApiErrors(async () => Response.json({ ok: true }))
    expect(response.status).toBe(200)
    expect(await response.json()).toEqual({ ok: true })
  })
})
