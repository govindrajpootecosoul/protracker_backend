const { body } = require('express-validator');

const emailValidator = body('email').isEmail().withMessage('Invalid email address');
const passwordValidator = body('password')
  .isLength({ min: 8 })
  .withMessage('Password must be at least 8 characters')
  .matches(/[a-z]/)
  .withMessage('Password must contain a lowercase letter')
  .matches(/[A-Z]/)
  .withMessage('Password must contain an uppercase letter')
  .matches(/[0-9]/)
  .withMessage('Password must contain a number');

module.exports = {
  emailValidator,
  passwordValidator,
};


