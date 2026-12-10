const eventDateFormatter = new Intl.DateTimeFormat('sv-SE', {
  timeZone: 'Europe/Moscow',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
});

function getEventDateError(date) {
  const invalidDateMessage = 'Укажите корректную дату мероприятия';
  if (typeof date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(date)) {
    return invalidDateMessage;
  }
  const parsedDate = new Date(date + 'T00:00:00Z');
  if (Number.isNaN(parsedDate.getTime()) || parsedDate.toISOString().slice(0, 10) !== date) {
    return invalidDateMessage;
  }
  return date < eventDateFormatter.format() ? 'Дата мероприятия не может быть в прошлом' : null;
}

module.exports = { getEventDateError };
