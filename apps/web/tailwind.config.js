// Keep the original fallback palette outside the ontology workspace, including
// Data Sources and embedded hosts. RGB triples preserve Tailwind's /opacity.
function scopedColors(colors, prefix = 'onto') {
  return Object.fromEntries(Object.entries(colors).map(([name, value]) => {
    const token = `${prefix}-${name}`;
    if (typeof value !== 'string') return [name, scopedColors(value, token)];
    const rgb = value.slice(1).match(/../g).map(channel => parseInt(channel, 16)).join(' ');
    return [name, `rgb(var(--${token}, ${rgb}) / <alpha-value>)`];
  }));
}

/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      colors: scopedColors({
        presentation: '#f7f7f5',
        'text-primary': '#363b42',
        'text-secondary': '#5b6167',
        'text-tertiary': '#96968f',
        'text-destructive': '#a6564e',
        'border-light': '#e3e3df',
        'border-medium': '#d2d2cd',
        'border-destructive': '#d8a9a4',
        'surface-primary': '#ffffff',
        'surface-secondary': '#efefec',
        'surface-hover': '#ecece8',
        'surface-active-alt': '#e9e9e5',
        primary: '#5d6e8a',
        'primary-foreground': '#ffffff',
        // Morandi palette: low-chroma, warm-grey undertone. Keep every accent on this scale.
        morandi: {
          blue: {
            50: '#f3f5f8',
            100: '#e6eaf0',
            200: '#cdd6e1',
            300: '#a9b6c7',
            400: '#8a9bb2',
            500: '#6e7f9c',
            600: '#5d6e8a',
            700: '#4a5871',
          },
          clay: {
            50: '#fbf1ec',
            100: '#fde8df',
            300: '#ddbbae',
            500: '#a05d45',
            700: '#7a3b2e',
          },
          sage: {
            50: '#eff4f1',
            100: '#e2eae7',
            200: '#c6d5cf',
            300: '#a8beb6',
            500: '#5e837a',
            600: '#4e6f67',
            700: '#47665f',
          },
          amber: {
            50: '#f7f1e4',
            100: '#f4ebda',
            200: '#e7dac0',
            400: '#c0a874',
            500: '#a98a4f',
            600: '#97803f',
            700: '#7c6236',
            900: '#4b3e24',
          },
          mauve: {
            50: '#f1eef4',
            100: '#ebe7ef',
            200: '#d8d2e0',
            500: '#7e7594',
            700: '#4c4661',
          },
          rose: {
            50: '#f8f0ef',
            200: '#e3c4c0',
            500: '#a6564e',
            700: '#8a4740',
          },
          stone: {
            100: '#ecece8',
            300: '#d2d2cd',
            500: '#8a8a85',
            700: '#5b6167',
          },
        },
      }),
    },
  },
  plugins: [],
};
