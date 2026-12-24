import { describe, expect, it } from 'vitest'
import { isAboutLocation } from './aboutRoute'

describe('isAboutLocation', () => {
  it('returns true for About addresses', () => {
    expect(isAboutLocation({ pathname: '/about', hash: '' })).toBe(true)
    expect(isAboutLocation({ pathname: '/about/', hash: '' })).toBe(true)
    expect(isAboutLocation({ pathname: '/', hash: '#/about' })).toBe(true)
  })

  it('accepts uppercase About addresses', () => {
    expect(isAboutLocation({ pathname: '/ABOUT', hash: '' })).toBe(true)
    expect(isAboutLocation({ pathname: '/', hash: '#/ABOUT' })).toBe(true)
  })

  it('returns false for other addresses', () => {
    expect(isAboutLocation({ pathname: '/', hash: '' })).toBe(false)
    expect(isAboutLocation({ pathname: '/chat', hash: '' })).toBe(false)
    expect(isAboutLocation({ pathname: '/', hash: '#/chat' })).toBe(false)
  })
})