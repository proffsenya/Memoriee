const path = require('node:path');
const { unlink } = require('node:fs/promises');

const uploadsDirectory = path.resolve(process.env.MEMORIEE_UPLOAD_DIR || path.join(__dirname, '../../uploads'));

const storedPhotoName = (url) => /^uploads\/([^/\\]+)$/.exec(url)?.[1];

const removeStoredPhoto = async (url) => {
  const name = storedPhotoName(url);
  if (name && name !== '.' && name !== '..') await unlink(path.join(uploadsDirectory, name)).catch(() => {});
};

module.exports = { uploadsDirectory, storedPhotoName, removeStoredPhoto };
