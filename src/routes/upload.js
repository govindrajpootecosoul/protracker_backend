const { Router } = require('express');
const auth = require('../middleware/auth');
const { uploadSingle, uploadMultiple, getFileUrl } = require('../middleware/upload');

const router = Router();

// All upload routes require authentication
router.use(auth.requireAuth);

// Single file upload
router.post('/single', uploadSingle, (req, res) => {
  try {
    if (!req.file) {
      return res.status(400).json({ success: false, message: 'No file uploaded' });
    }

    const fileUrl = getFileUrl(req.file.filename);

    return res.json({
      success: true,
      message: 'File uploaded successfully',
      data: {
        filename: req.file.filename,
        originalName: req.file.originalname,
        mimetype: req.file.mimetype,
        size: req.file.size,
        url: fileUrl,
      },
    });
  } catch (error) {
    return res.status(500).json({ success: false, message: 'Upload failed' });
  }
});

// Multiple file upload
router.post('/multiple', uploadMultiple, (req, res) => {
  try {
    if (!req.files || req.files.length === 0) {
      return res.status(400).json({ success: false, message: 'No files uploaded' });
    }

    const files = req.files.map((file) => ({
      filename: file.filename,
      originalName: file.originalname,
      mimetype: file.mimetype,
      size: file.size,
      url: getFileUrl(file.filename),
    }));

    return res.json({
      success: true,
      message: `${files.length} file(s) uploaded successfully`,
      data: files,
    });
  } catch (error) {
    return res.status(500).json({ success: false, message: 'Upload failed' });
  }
});

module.exports = router;

