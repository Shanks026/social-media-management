// Line item values as the invoice form holds them: numbers arrive as strings
// from the inputs, so every read goes through toNumber().

export const EMPTY_ITEM = { description: '', quantity: '1', unit_price: '' }

export const toNumber = (value) => parseFloat(value) || 0

/** The invoice total: quantity x unit price over every row. */
export function itemsTotal(items) {
  return (items || []).reduce((sum, item) => sum + toNumber(item.quantity) * toNumber(item.unit_price), 0)
}

/** Rows ready to save: trimmed text and real numbers. */
export function itemsPayload(items) {
  return items.map((item) => ({
    description: item.description.trim(),
    quantity: toNumber(item.quantity),
    unit_price: toNumber(item.unit_price),
  }))
}
