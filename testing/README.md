# TapSafe Testing Suites

Consolidated automated test suites for the TapSafe web-only phishing investigation and containment platform.

## Suites & Directories

- `testing/web/`: Web application component, route discovery, and API endpoint completeness tests (`test_routes.js`, `test_api_endpoints.js`).
- `testing/backend/`: URL/SSRF validation, TapSafe risk analyzer, sandbox egress policy, synthetic lab fixtures, RBAC, models, and audit tests (`test_backend.js`, `test_tapsafe_core.js`, `test_clerk_auth.js`, `test_secops_modules.js`, `test_models.js`, `test_services_controllers.js`).
- `testing/ml/`: Feature extraction, data pipelines, model export, adversarial cases, and training evaluation tests.
- `testing/integration/`: End-to-end detection pipeline integration verification (`test_integration.js`, `test_pipeline_e2e.js`).

## Running Tests

```bash
npm test
```
