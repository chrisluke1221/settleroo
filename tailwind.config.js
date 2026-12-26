/** @type {import('tailwindcss').Config} */
module.exports = {
  content: [
    "./src/**/*.{js,jsx,ts,tsx}",
  ],
  theme: {
    extend: {
      colors: {
        // Deep teal accent — replaces the stock blue, money-adjacent without being bank-boring.
        primary: {
          50: '#eef9f6',
          100: '#e2f4ee',
          200: '#99f6e4',
          300: '#5eead4',
          400: '#2dd4bf',
          500: '#14b8a6',
          600: '#08675c',
          700: '#07574d',
          800: '#115e59',
          900: '#134e4a',
        },
        // Shared ink and surface colours.
        secondary: {
          50: '#f7f9f8',
          100: '#eff4f2',
          200: '#dce5e2',
          300: '#abbfb9',
          400: '#637a74',
          500: '#506660',
          600: '#435d56',
          700: '#314f48',
          800: '#1d403a',
          900: '#132e29',
        },
        // Semantic colors — reserved exclusively for payment states, never used decoratively.
        success: {
          50: '#f0fdf4',
          100: '#dcfce7',
          600: '#16a34a',
          700: '#15803d',
        },
        warning: {
          50: '#fffbeb',
          100: '#fef3c7',
          600: '#d97706',
          700: '#b45309',
        },
        danger: {
          50: '#fef2f2',
          100: '#fee2e2',
          600: '#dc2626',
          700: '#b91c1c',
        },
      },
      fontFamily: {
        sans: ['DM', 'system-ui', 'sans-serif'],
      },
    },
  },
  plugins: [],
}
