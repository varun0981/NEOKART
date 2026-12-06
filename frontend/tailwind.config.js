/** @type {import('tailwindcss').Config} */
export default {
  content: ["./index.html", "./src/**/*.{js,jsx}"],
  theme: {
    extend: {
      colors: {
        pine: "#1C3334",
        slate: "#2F4454",
        rose: "#DA7B93",
        teal: "#376E6F",
        plum: "#2E151B",
        mist: "#B8C4CC"
      }
    }
  },
  plugins: []
};
