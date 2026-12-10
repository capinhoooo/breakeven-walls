export const formatStringToNumericDecimals = (
  val: string,
  maxDecimals: number = 6,
): string => {
  const cleanedValue = val.replace(/[^0-9.]/g, '')
  const parts = cleanedValue.split('.')

  if (parts.length > 2) {
    return parts.slice(0, 2).join('.')
  }

  parts[0] = parts[0].replace(/^0+(?=\d)/, '')

  if (parts[0] === '') {
    parts[0] = '0'
  }

  if (parts[1] !== undefined) {
    parts[1] = parts[1].substring(0, maxDecimals)
  }

  const formattedIntegerPart = parts[0]
    .split('')
    .reverse()
    .join('')
    .replace(/(\d{3}(?!$))/g, '$1,')
    .split('')
    .reverse()
    .join('')

  return formattedIntegerPart + (parts[1] !== undefined ? `.${parts[1]}` : '')
}

export const serializeFormattedStringToFloat = (val: string): number => {
  try {
    return parseFloat(val.replace(/,/g, ''))
  } catch {
    return 0
  }
}

export const formatNumberToKMB = (num: number): string => {
  try {
    if (num >= 1_000_000_000) {
      return (num / 1_000_000_000).toFixed(1).replace(/\.0$/, '') + 'B'
    }
    if (num >= 1_000_000) {
      return (num / 1_000_000).toFixed(1).replace(/\.0$/, '') + 'M'
    }
    if (num >= 1_000) {
      return (num / 1_000).toFixed(1).replace(/\.0$/, '') + 'K'
    }
    return num.toString()
  } catch {
    return '-'
  }
}

