-- ランキング用のテーブル
CREATE TABLE IF NOT EXISTS sessions (
  id TEXT PRIMARY KEY,
  player_id TEXT NOT NULL,
  name TEXT NOT NULL,
  state TEXT NOT NULL,
  created_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS scores (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  board TEXT NOT NULL,       -- "ta10:easy" "endless:oni" "daily:2026-12-09"
  player_id TEXT NOT NULL,
  name TEXT NOT NULL,
  value INTEGER NOT NULL,    -- タイム(ms) または 正解数
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS scores_board ON scores (board, player_id, value);

-- デイリーは1人1日1回
CREATE TABLE IF NOT EXISTS daily_plays (
  date TEXT NOT NULL,
  player_id TEXT NOT NULL,
  session_id TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  PRIMARY KEY (date, player_id)
);
