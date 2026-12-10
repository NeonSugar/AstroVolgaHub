const CYRILLIC_LETTERS = 'АВЕКМНОРСТУХ';
const LATIN_LETTERS = 'ABEKMHOPCTYX';
const REGISTRATION_LETTER = new RegExp(`[${CYRILLIC_LETTERS}]`);
const PLATE_PATTERN = new RegExp(`^[${CYRILLIC_LETTERS}]\\d{3}[${CYRILLIC_LETTERS}]{2}(?:\\d{2}|[1-9]\\d{2})$`);

export const PLATE_ERROR = 'Введите российский госномер в формате А123АА 77 или А123АА 185.';

function compactPlate(value) {
  return value.normalize('NFKC').toUpperCase().replace(/[\s-]/g, '')
    .replace(/[ABEKMHOPCTYX]/g, (letter) => CYRILLIC_LETTERS[LATIN_LETTERS.indexOf(letter)]);
}

export function normalizePlate(value) {
  if (typeof value !== 'string' || value.length > 32) return null;
  const plate = compactPlate(value);
  return PLATE_PATTERN.test(plate) && !/^0+$/.test(plate.slice(6)) ? plate : null;
}

export function formatPlateInput(value) {
  const plate = compactPlate(value);
  if (plate.length > 9 || [...plate].some((char, index) => {
    const isLetterPosition = index === 0 || index === 4 || index === 5;
    return !(isLetterPosition ? REGISTRATION_LETTER : /\d/).test(char);
  })) return value;
  return plate.length <= 6 ? plate : `${plate.slice(0, 6)} ${plate.slice(6)}`;
}
