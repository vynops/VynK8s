import { spawnSync } from 'node:child_process'
const args = [
  'vitest run src/lib/__tests__/incident-evaluation.test.ts src/lib/__tests__/ai-diagnosis-eval.test.ts',
]
const result = process.platform === 'win32'
  ? spawnSync(process.env.ComSpec ?? 'cmd.exe', ['/d', '/s', '/c', `npx ${args[0]}`], {
    stdio: 'inherit',
    env: { ...process.env, RUN_AI_EVAL: '1' },
  })
  : spawnSync('npx', args[0].split(' '), {
  stdio: 'inherit',
  env: { ...process.env, RUN_AI_EVAL: '1' },
})

if (result.error) {
  console.error(`Could not start the AI evaluation: ${result.error.message}`)
  process.exitCode = 1
} else {
  process.exitCode = result.status ?? 1
}
