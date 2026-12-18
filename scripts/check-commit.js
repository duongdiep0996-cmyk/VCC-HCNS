// Kiểm tra các file sắp commit (git hook pre-commit gọi tự động; chạy tay: npm run check:commit).
// Chặn: dữ liệu thật / bí mật (.env, data/, CSDL, khoá, token, Excel...), file của máy cá nhân, file quá lớn,
// sửa giao diện mà chưa build lại frontend/dist. Quy tắc đầy đủ: CLAUDE.md mục "Commit và push".
const { execFileSync } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');

const MAX_MB = 5;

/** Đường dẫn không bao giờ được commit (dữ liệu thật, bí mật, file máy cá nhân, file sinh ra). */
const FORBIDDEN = [
  [/(^|\/)\.env$/, 'file .env (cấu hình thật, có thể chứa khoá) – chỉ commit .env.example'],
  [/(^|\/)\.env\.(?!example$)[^/]+$/, 'file .env.* (cấu hình thật)'],
  [/^data(-[^/]*)?\//, 'thư mục data/ (CSDL, ảnh CCCD, tài liệu mã hoá, sao lưu)'],
  [/\.(db|db-wal|db-shm|sqlite3?)$/i, 'file cơ sở dữ liệu'],
  [/(^|\/)\.secret-key$/, 'khoá mã hoá tài liệu'],
  [/\.(pem|key|p12|pfx)$/i, 'chứng chỉ / khoá riêng'],
  [/(^|\/)\.cloudflared\/|(^|\/)cert\.pem$|cloudflared.*\.json$/i, 'thông tin đăng nhập Cloudflare Tunnel'],
  [/\.(xlsx|xls|xlsm|csv)$/i, 'file Excel / CSV (thường là dữ liệu nhân sự thật)'],
  [/^tools\//, 'thư mục tools/ (Node đi kèm, rất lớn)'],
  [/(^|\/)node_modules\//, 'node_modules'],
  [/\.log$/i, 'file log'],
  [/\.tsbuildinfo$/, 'bộ nhớ đệm TypeScript'],
  [/(^|\/)\.claude\/settings\.local\.json$/, 'cấu hình Claude Code riêng của máy'],
  [/(^|\/)(scratchpad|__test[^/]*)(\/|$)|^frontend\/public\/__test/i, 'file thử tạm'],
];

/** Nội dung có dấu hiệu bí mật (chỉ xét các dòng thêm mới). */
const SECRET_PATTERNS = [
  [/-----BEGIN [A-Z ]*PRIVATE KEY-----/, 'khoá riêng (PRIVATE KEY)'],
  [/\bMASTER_KEY\s*=\s*[A-Za-z0-9+/]{40,}={0,2}/, 'giá trị MASTER_KEY'],
  [/\bFPTAI_API_KEY\s*=\s*[A-Za-z0-9]{16,}/, 'giá trị FPTAI_API_KEY'],
  [/\beyJhIjoi[A-Za-z0-9_-]{40,}/, 'token Cloudflare Tunnel'],
  [/\bservice install\s+eyJ[A-Za-z0-9_-]{40,}/, 'token Cloudflare Tunnel'],
  [/\bgh[pousr]_[A-Za-z0-9]{30,}/, 'token GitHub'],
  [/AppData[\\/]+Local[\\/]+Temp[\\/]+claude/i, 'đường dẫn thư mục tạm của AI trên máy cá nhân'],
];

/** Sửa những phần này của giao diện thì phải build lại và commit frontend/dist cùng lúc. */
const FE_SOURCE = /^frontend\/(src\/|public\/|index\.html$|vite\.config\.ts$|package(-lock)?\.json$|tsconfig[^/]*\.json$)/;

/**
 * Kiểm tra danh sách file sắp commit. Hàm thuần (không gọi git) để kiểm thử được.
 * @param {{ path: string, size?: number, added?: string }[]} files  added = các dòng thêm mới (nếu là file chữ)
 * @returns {{ errors: string[], warnings: string[] }}
 */
function checkFiles(files) {
  const errors = [];
  const warnings = [];
  for (const f of files) {
    const p = f.path.replace(/\\/g, '/');
    for (const [re, why] of FORBIDDEN) if (re.test(p)) errors.push(`${p}: không commit ${why}.`);
    if (f.size != null && f.size > MAX_MB * 1024 * 1024 && !p.startsWith('frontend/dist/')) {
      errors.push(`${p}: file ${(f.size / 1048576).toFixed(1)} MB > ${MAX_MB} MB – không đưa file lớn vào git.`);
    }
    if (f.added && p !== 'scripts/check-commit.js' && !p.startsWith('test/')) {
      for (const [re, why] of SECRET_PATTERNS) if (re.test(f.added)) errors.push(`${p}: có ${why} – xoá khỏi file trước khi commit.`);
    }
  }
  const paths = files.map((f) => f.path.replace(/\\/g, '/'));
  const feChanged = paths.filter((p) => FE_SOURCE.test(p));
  if (feChanged.length && !paths.some((p) => p.startsWith('frontend/dist/'))) {
    errors.push(
      `Có sửa giao diện (${feChanged.slice(0, 3).join(', ')}${feChanged.length > 3 ? '…' : ''}) nhưng chưa có frontend/dist trong commit: ` +
        'chạy "cd frontend && npm run typecheck && npm run build" rồi "git add frontend/dist".',
    );
  }
  if (paths.some((p) => p.startsWith('server/routes/') || p === 'server/config.js') && !paths.some((p) => p.startsWith('docs/') || p === 'CLAUDE.md' || p === '.env.example')) {
    warnings.push('Có sửa API / cấu hình máy chủ nhưng không sửa tài liệu nào – kiểm tra docs/, .env.example, CLAUDE.md có cần cập nhật không.');
  }
  return { errors, warnings };
}

/** Đọc các file đang stage từ git. */
function stagedFiles(cwd) {
  const git = (...args) => execFileSync('git', args, { cwd, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
  const names = git('diff', '--cached', '--name-only', '--diff-filter=ACMR', '-z').split('\0').filter(Boolean);
  return names.map((p) => {
    let size;
    try {
      size = Number(git('cat-file', '-s', `:${p}`).trim());
    } catch {
      size = undefined;
    }
    let added = '';
    try {
      added = git('diff', '--cached', '--unified=0', '--no-color', '--', p)
        .split('\n')
        .filter((l) => l.startsWith('+') && !l.startsWith('+++'))
        .join('\n');
    } catch {
      /* file nhị phân / lỗi đọc: bỏ qua phần quét nội dung */
    }
    return { path: p, size, added };
  });
}

if (require.main === module) {
  const root = path.resolve(__dirname, '..');
  const files = stagedFiles(root);
  if (!files.length) process.exit(0);
  const { errors, warnings } = checkFiles(files);
  for (const w of warnings) console.warn('[CẢNH BÁO] ' + w);
  if (errors.length) {
    console.error('\n[CHẶN COMMIT] ' + errors.length + ' vấn đề:');
    for (const e of errors) console.error('  - ' + e);
    console.error('\nSửa xong rồi commit lại. Bỏ file khỏi commit: git restore --staged <file>. Quy tắc: CLAUDE.md mục "Commit và push".\n');
    process.exit(1);
  }
  if (!fs.existsSync(path.join(root, 'frontend', 'dist', 'index.html'))) {
    console.error('[CHẶN COMMIT] Thiếu frontend/dist/index.html – máy chủ sẽ không có giao diện. Chạy: cd frontend && npm run build');
    process.exit(1);
  }
  console.log(`[check-commit] ${files.length} file – OK`);
}

module.exports = { checkFiles };
