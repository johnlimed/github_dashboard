import js from '@eslint/js'
import tseslint from 'typescript-eslint'

// Undefined names are left to the type check, which also covers the .js files.
export default tseslint.config({ ignores: ['build', 'dist', 'src-tauri'] }, js.configs.recommended, tseslint.configs.recommended, { rules: { 'no-undef': 'off' } })
