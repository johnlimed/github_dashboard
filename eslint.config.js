import js from '@eslint/js'
import tseslint from 'typescript-eslint'

// Undefined names are left to the type check, which also covers public/*.js.
export default tseslint.config(js.configs.recommended, tseslint.configs.recommended, { rules: { 'no-undef': 'off' } })
