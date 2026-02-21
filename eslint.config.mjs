import securityPlugin from 'eslint-plugin-security';
import importPlugin from 'eslint-plugin-import';

export default [
    {
        plugins: {
            security: securityPlugin,
            import: importPlugin
        },
        rules: {
            "security/detect-non-literal-fs-filename": "off",
            "security/detect-non-literal-require": "off",
            "import/no-dynamic-require": "off"
        }
    }
];
