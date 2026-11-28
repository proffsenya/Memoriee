const normalizeGuestCode = (value) => {
  if (typeof value !== 'string' || value.length > 32) return null;
  const code = value.replace(/[\s-]/g, '');
  return /^[0-9]{6}$/.test(code) ? code : null;
};

module.exports = { normalizeGuestCode };
