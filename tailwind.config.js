/** @type {import('tailwindcss').Config} */
module.exports = {
  content: [
    './www/**/*.html',
    './www/js/**/*.js'
  ],
  theme: {
    extend: {
      boxShadow: {
        xs: '0 1px 2px 0 rgb(0 0 0 / 0.05)'
      },
      backdropBlur: {
        xs: '2px'
      }
    }
  },
  plugins: []
};
