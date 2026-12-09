import { string } from 'rollup-plugin-string';
import { minify } from 'terser';

function terserMinify(options) {
  return {
    name: 'terser-minify',
    async renderChunk(code) {
      const result = await minify(code, options);
      return { code: result.code, map: null };
    },
  };
}

export default {
  input: 'src/index.js',
  output: {
    file: 'dist/astryxtube.js',
    format: 'iife',
    compact: true,
    intro: 'if (window.__astryxTubeLoaded) return; window.__astryxTubeLoaded = true;',
  },
  plugins: [
    string({
      include: '**/*.css',
    }),
    terserMinify({
      ecma: 2022,
      module: false,
      compress: {
        ecma: 2022,
        passes: 2,
        pure_getters: true,
        drop_debugger: true,
      },
      mangle: true,
      format: {
        comments: false,
      },
    }),
  ],
};
