-- =====================================================================
-- The Elf AI Workshop - MySQL schema (hand-written)
-- Team Reedmii: Michael Tewabe, Raif Njie
--
-- Run on Codd with the MySQL CLI, inside YOUR assigned database:
--   mysql -u <your_user> -p <your_assigned_db> < database/schema.sql
-- There is intentionally no CREATE DATABASE / USE statement here.
-- Tables are dropped child-first so the script can be re-run safely.
-- =====================================================================

SET NAMES utf8mb4;

DROP TABLE IF EXISTS analytics_events;
DROP TABLE IF EXISTS magic_events;
DROP TABLE IF EXISTS user_gifts;
DROP TABLE IF EXISTS scores;
DROP TABLE IF EXISTS algorithm_runs;
DROP TABLE IF EXISTS game_runs;
DROP TABLE IF EXISTS solution_paths;
DROP TABLE IF EXISTS puzzle_configs;
DROP TABLE IF EXISTS preferences;
DROP TABLE IF EXISTS profiles;
DROP TABLE IF EXISTS users;

-- ---------------------------------------------------------------------
-- Users & authentication (password_hash comes from PHP password_hash())
-- ---------------------------------------------------------------------
CREATE TABLE users (
  id            INT UNSIGNED NOT NULL AUTO_INCREMENT,
  username      VARCHAR(30)  NOT NULL,
  password_hash VARCHAR(255) NOT NULL,
  created_at    DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
  last_login_at DATETIME     NULL,
  PRIMARY KEY (id),
  UNIQUE KEY uq_users_username (username)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- Profile = progress owned by the server (story, magic, earned theme)
CREATE TABLE profiles (
  user_id          INT UNSIGNED NOT NULL,
  display_name     VARCHAR(30)  NOT NULL,
  story_chapter    TINYINT UNSIGNED NOT NULL DEFAULT 1,   -- highest unlocked chapter
  magic_balance    TINYINT UNSIGNED NOT NULL DEFAULT 0,   -- earned "snowflake charms"
  earned_theme     ENUM('workshop','golden') NOT NULL DEFAULT 'workshop',
  theme_reason     VARCHAR(120) NULL,                      -- inputs that selected the theme
  updated_at       DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (user_id),
  CONSTRAINT fk_profiles_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- Preferences = choices the player makes
CREATE TABLE preferences (
  user_id        INT UNSIGNED NOT NULL,
  color_scheme   ENUM('auto','day','night') NOT NULL DEFAULT 'auto',
  image_mode     ENUM('elf','reindeer','santa') NOT NULL DEFAULT 'elf',
  board_size     TINYINT UNSIGNED NOT NULL DEFAULT 4,
  sound_on       TINYINT(1) NOT NULL DEFAULT 0,
  updated_at     DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (user_id),
  CONSTRAINT fk_prefs_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
  CONSTRAINT chk_prefs_size CHECK (board_size IN (3,4,6,8,10))
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- ---------------------------------------------------------------------
-- Puzzle storage: configuration, measured difficulty, solution paths
-- start_state = comma-separated tiles, row-major, 0 = blank
-- ---------------------------------------------------------------------
CREATE TABLE puzzle_configs (
  id               INT UNSIGNED NOT NULL AUTO_INCREMENT,
  created_by       INT UNSIGNED NULL,
  size             TINYINT UNSIGNED NOT NULL,
  difficulty       ENUM('easy','medium','hard') NOT NULL,
  image_mode       ENUM('elf','reindeer','santa') NOT NULL,
  start_state      VARCHAR(400) NOT NULL,
  manhattan        SMALLINT UNSIGNED NOT NULL,     -- measured heuristic distance
  optimal_length   SMALLINT UNSIGNED NULL,         -- set only when A* proved it
  generator_steps  SMALLINT UNSIGNED NOT NULL,     -- strategic moves used to generate
  created_at       DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY idx_puzzles_size_diff (size, difficulty),
  CONSTRAINT fk_puzzles_user FOREIGN KEY (created_by) REFERENCES users(id) ON DELETE SET NULL,
  CONSTRAINT chk_puzzles_size CHECK (size IN (3,4,6,8,10))
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- Only real solutions are stored here; a cutoff never creates a row.
CREATE TABLE solution_paths (
  id          INT UNSIGNED NOT NULL AUTO_INCREMENT,
  puzzle_id   INT UNSIGNED NOT NULL,
  algorithm   ENUM('bfs','dfs','astar') NOT NULL,
  path        TEXT NOT NULL,                 -- comma-separated tile numbers moved
  length      SMALLINT UNSIGNED NOT NULL,
  created_at  DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_solution_puzzle_algo (puzzle_id, algorithm),
  CONSTRAINT fk_solution_puzzle FOREIGN KEY (puzzle_id) REFERENCES puzzle_configs(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- ---------------------------------------------------------------------
-- Game sessions (one row per run)
-- ---------------------------------------------------------------------
CREATE TABLE game_runs (
  id            INT UNSIGNED NOT NULL AUTO_INCREMENT,
  user_id       INT UNSIGNED NOT NULL,
  puzzle_id     INT UNSIGNED NOT NULL,
  status        ENUM('active','completed','abandoned') NOT NULL DEFAULT 'active',
  hints_left    TINYINT UNSIGNED NOT NULL DEFAULT 3,   -- per-run allowance, reset each run
  hints_used    TINYINT UNSIGNED NOT NULL DEFAULT 0,
  moves         SMALLINT UNSIGNED NULL,
  seconds       INT UNSIGNED NULL,
  started_at    DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  ended_at      DATETIME NULL,
  PRIMARY KEY (id),
  KEY idx_runs_user_status (user_id, status),
  KEY idx_runs_puzzle (puzzle_id),
  CONSTRAINT fk_runs_user   FOREIGN KEY (user_id)   REFERENCES users(id) ON DELETE CASCADE,
  CONSTRAINT fk_runs_puzzle FOREIGN KEY (puzzle_id) REFERENCES puzzle_configs(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- Leaderboard: exactly one score per completed run (UNIQUE run_id)
CREATE TABLE scores (
  id          INT UNSIGNED NOT NULL AUTO_INCREMENT,
  run_id      INT UNSIGNED NOT NULL,
  user_id     INT UNSIGNED NOT NULL,
  size        TINYINT UNSIGNED NOT NULL,
  difficulty  ENUM('easy','medium','hard') NOT NULL,
  image_mode  ENUM('elf','reindeer','santa') NOT NULL,
  assisted    TINYINT(1) NOT NULL,
  moves       SMALLINT UNSIGNED NOT NULL,
  seconds     INT UNSIGNED NOT NULL,
  created_at  DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_scores_run (run_id),
  KEY idx_scores_board (size, difficulty, assisted, moves, seconds, created_at),
  CONSTRAINT fk_scores_run  FOREIGN KEY (run_id)  REFERENCES game_runs(id) ON DELETE CASCADE,
  CONSTRAINT fk_scores_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- ---------------------------------------------------------------------
-- Algorithm analytics: BFS / DFS / A* measurements
-- status 'cutoff' => solution_length is NULL and no solution/win is stored
-- ---------------------------------------------------------------------
CREATE TABLE algorithm_runs (
  id               INT UNSIGNED NOT NULL AUTO_INCREMENT,
  puzzle_id        INT UNSIGNED NOT NULL,
  user_id          INT UNSIGNED NULL,
  algorithm        ENUM('bfs','dfs','astar') NOT NULL,
  budget           INT UNSIGNED NOT NULL,        -- max states allowed to expand
  states_expanded  INT UNSIGNED NOT NULL,
  max_frontier     INT UNSIGNED NOT NULL,        -- peak memory proxy
  elapsed_ms       DECIMAL(10,2) NOT NULL,
  status           ENUM('solved','cutoff') NOT NULL,
  solution_length  SMALLINT UNSIGNED NULL,
  created_at       DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY idx_algo_puzzle (puzzle_id, algorithm),
  CONSTRAINT fk_algo_puzzle FOREIGN KEY (puzzle_id) REFERENCES puzzle_configs(id) ON DELETE CASCADE,
  CONSTRAINT fk_algo_user   FOREIGN KEY (user_id)   REFERENCES users(id) ON DELETE SET NULL,
  CONSTRAINT chk_algo_cutoff CHECK (
    (status = 'solved' AND solution_length IS NOT NULL) OR
    (status = 'cutoff' AND solution_length IS NULL)
  )
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- ---------------------------------------------------------------------
-- Undergraduate features
-- ---------------------------------------------------------------------
-- Gift & reward inventory: UNIQUE(user, gift) blocks duplicates
CREATE TABLE user_gifts (
  id         INT UNSIGNED NOT NULL AUTO_INCREMENT,
  user_id    INT UNSIGNED NOT NULL,
  gift_code  VARCHAR(40) NOT NULL,
  run_id     INT UNSIGNED NULL,
  earned_at  DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_gift_user_code (user_id, gift_code),
  CONSTRAINT fk_gift_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
  CONSTRAINT fk_gift_run  FOREIGN KEY (run_id)  REFERENCES game_runs(id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- Magic power-up ledger (earn = +1, spend = -1); balance lives in profiles
CREATE TABLE magic_events (
  id          INT UNSIGNED NOT NULL AUTO_INCREMENT,
  user_id     INT UNSIGNED NOT NULL,
  run_id      INT UNSIGNED NULL,
  delta       TINYINT NOT NULL,
  reason      VARCHAR(40) NOT NULL,
  created_at  DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY idx_magic_user (user_id),
  CONSTRAINT fk_magic_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
  CONSTRAINT fk_magic_run  FOREIGN KEY (run_id)  REFERENCES game_runs(id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- Player behavior analytics (logins, mode choices, hint use, etc.)
CREATE TABLE analytics_events (
  id          INT UNSIGNED NOT NULL AUTO_INCREMENT,
  user_id     INT UNSIGNED NULL,
  event_type  VARCHAR(40) NOT NULL,
  detail      VARCHAR(255) NULL,
  created_at  DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY idx_events_type_time (event_type, created_at),
  CONSTRAINT fk_events_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
