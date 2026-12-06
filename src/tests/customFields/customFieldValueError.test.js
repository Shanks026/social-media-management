import { describe, it, expect } from 'vitest'
import { customFieldValueError } from '@/lib/domain/customFields'

// #317: the browser checks a value the way the check_custom_fields trigger
// does (custom_field_value_error), so a wrong one shows before it is sent.

const f = (type, label = 'Field') => ({ type, label, options: [{ key: 'warm', is_archived: false }, { key: 'shy', is_archived: true }] })

describe('customFieldValueError', () => {
  it.each([
    ['text', 'Hello', null],
    ['text', 'x'.repeat(501), 'Field needs text of up to 500 characters.'],
    ['long_text', 'x'.repeat(10001), 'Field needs text of up to 10,000 characters.'],
    ['url', 'https://a.test/b', null],
    ['url', 'a.test', 'Field needs a link starting with http:// or https://.'],
    ['number', 12.5, null],
    ['money', Number.NaN, 'Field needs a number.'],
    ['date', '2027-03-31', null],
    ['date', '2027-02-30', 'Field needs a date (YYYY-MM-DD).'],
    ['single_select', 'warm', null],
    ['multi_select', ['warm', 'warm'], 'Field needs some of its options, each once.'],
  ])('%s, case %#', (type, value, expected) => {
    expect(customFieldValueError(f(type), value)).toBe(expected)
  })

  it('lets an empty value through: it clears the field', () => {
    expect(customFieldValueError(f('url'), '')).toBeNull()
    expect(customFieldValueError(f('number'), null)).toBeNull()
  })
})
