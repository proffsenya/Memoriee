const multer = require('multer');
const path = require('path');
const { v4: uuidv4 } = require('uuid');
const { uploadsDirectory } = require('../config/photoStorage');

const storage = multer.diskStorage({
  destination: uploadsDirectory,
  filename: (req, file, cb) => {
    const ext = path.extname(file.originalname);
    cb(null, `${uuidv4()}${ext}`);
  },
});

const upload = multer({ storage, limits: { fileSize: 5 * 1024 * 1024 } }); // 5MB

module.exports = upload;
