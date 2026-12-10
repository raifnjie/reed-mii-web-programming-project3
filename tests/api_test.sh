#!/usr/bin/env bash
# =====================================================================
# End-to-end API test against the DEPLOYED app on Codd (real MySQL).
#   bash tests/api_test.sh https://codd.cs.gsu.edu/~YOURID/reed-mii-project3
# Creates one throwaway user (elf_test_<timestamp>) and checks every
# endpoint's success AND failure paths. Uses only curl + grep.
# =====================================================================
BASE="${1:?Usage: bash tests/api_test.sh <app base URL>}"
API="$BASE/api"
JAR="$(mktemp)"
USER="elf_test_$(date +%s)"
PASS=0; FAIL=0; OUT=""
ANCHOR='[6,4,2,1,0,3,7,5,8]'           # 3x3 anchor board (seed 2026, medium)
SOLUTION='[4,6,1,4,6,2,3,6,5,8]'       # its optimal 10-move A* solution

# req <METHOD> <path> <json body or ""> <expected HTTP code> <description>
req() {
  local method="$1" path="$2" body="$3" expect="$4" name="$5" code
  if [ -n "$body" ]; then
    OUT=$(curl -s -b "$JAR" -c "$JAR" -X "$method" -H 'Content-Type: application/json' \
          --data "$body" -w '\n%{http_code}' "$API/$path")
  else
    OUT=$(curl -s -b "$JAR" -c "$JAR" -X "$method" -w '\n%{http_code}' "$API/$path")
  fi
  code="${OUT##*$'\n'}"; OUT="${OUT%$'\n'*}"
  if [ "$code" = "$expect" ]; then PASS=$((PASS+1)); echo "PASS [$code] $name"
  else FAIL=$((FAIL+1)); echo "FAIL [$code, expected $expect] $name"; echo "     $OUT"; fi
}
field() { echo "$OUT" | grep -o "\"$1\":[0-9]*" | head -1 | cut -d: -f2; }

echo "== Public reads"
req GET  "scores_list.php?size=4&difficulty=medium&assisted=0" "" 200 "leaderboard read"
req GET  "scores_list.php?size=5&difficulty=medium&assisted=0" "" 422 "leaderboard rejects size 5"
req GET  "auth_me.php" "" 401 "not logged in -> 401"

echo "== Validation & auth"
req POST "auth_register.php" '{bad json' 400 "malformed JSON -> 400"
req POST "auth_register.php" '{"username":"a!","password":"short"}' 422 "invalid username/password -> 422"
req POST "auth_register.php" "{\"username\":\"$USER\",\"password\":\"password123\"}" 201 "register $USER"
req POST "auth_register.php" "{\"username\":\"$USER\",\"password\":\"password123\"}" 409 "duplicate username -> 409"
req GET  "auth_me.php" "" 200 "session restored"

echo "== Runs & hints (magic power-ups)"
req POST "runs_start.php" '{"size":3,"difficulty":"medium","imageMode":"elf","tiles":[4,6,2,1,0,3,7,5,8],"generatorSteps":10,"optimalLength":null}' 422 "unsolvable board rejected"
req POST "runs_start.php" "{\"size\":3,\"difficulty\":\"medium\",\"imageMode\":\"elf\",\"tiles\":$ANCHOR,\"generatorSteps\":10,\"optimalLength\":10}" 201 "start run A on anchor board"
RUN_A=$(field runId); PUZZLE=$(field puzzleId)
req POST "hint_use.php" "{\"runId\":$RUN_A}" 200 "hint 1 (allowance)"
req POST "hint_use.php" "{\"runId\":$RUN_A}" 200 "hint 2 (allowance)"
req POST "hint_use.php" "{\"runId\":$RUN_A}" 200 "hint 3 (allowance)"
req POST "hint_use.php" "{\"runId\":$RUN_A}" 409 "hint 4 rejected: no magic left"

req POST "runs_start.php" "{\"puzzleId\":$PUZZLE}" 201 "reset -> run B on same puzzle (A abandoned)"
RUN_B=$(field runId)

echo "== Score save (server replay)"
req POST "scores_save.php" '{oops' 400 "malformed JSON -> 400"
req POST "scores_save.php" "{\"runId\":\"$RUN_B\",\"moves\":$SOLUTION,\"seconds\":-5}" 422 "string runId + negative seconds -> 422"
req POST "scores_save.php" "{\"runId\":$RUN_B,\"moves\":[4,6],\"seconds\":5}" 422 "moves that do not solve -> 422"
req POST "scores_save.php" "{\"runId\":$RUN_B,\"moves\":$SOLUTION,\"seconds\":99999}" 422 "time longer than run existed -> 422"
req POST "scores_save.php" "{\"runId\":$RUN_B,\"moves\":$SOLUTION,\"seconds\":5}" 201 "valid unassisted solve saved"
echo "     $OUT"
req POST "scores_save.php" "{\"runId\":$RUN_B,\"moves\":$SOLUTION,\"seconds\":5}" 409 "duplicate completion -> 409"
req POST "scores_save.php" "{\"runId\":$RUN_A,\"moves\":$SOLUTION,\"seconds\":5}" 409 "abandoned run cannot complete -> 409"
req POST "hint_use.php" "{\"runId\":$RUN_B}" 409 "hint on completed run -> 409"
req GET  "scores_list.php?size=3&difficulty=medium&assisted=0" "" 200 "leaderboard shows the new score"
echo "$OUT" | grep -q "$USER" && { PASS=$((PASS+1)); echo "PASS        $USER is on the 3x3 medium unassisted board"; } \
                             || { FAIL=$((FAIL+1)); echo "FAIL        $USER missing from leaderboard"; }

echo "== Algorithm runs"
req POST "algorithm_save.php" "{\"puzzleId\":$PUZZLE,\"runs\":[{\"algorithm\":\"bfs\",\"budget\":5,\"statesExpanded\":5,\"maxFrontier\":8,\"elapsedMs\":0.1,\"status\":\"cutoff\",\"solutionLength\":10,\"path\":$SOLUTION}]}" 422 "cutoff claiming a solution -> 422"
req POST "algorithm_save.php" "{\"puzzleId\":$PUZZLE,\"runs\":[{\"algorithm\":\"astar\",\"budget\":200000,\"statesExpanded\":10,\"maxFrontier\":13,\"elapsedMs\":0.1,\"status\":\"solved\",\"solutionLength\":10,\"path\":$SOLUTION},{\"algorithm\":\"bfs\",\"budget\":5,\"statesExpanded\":5,\"maxFrontier\":8,\"elapsedMs\":0.1,\"status\":\"cutoff\",\"solutionLength\":null,\"path\":null}]}" 201 "A* solved + BFS cutoff saved"
req GET  "analytics_list.php" "" 200 "analytics read"

echo "== Story mode & gifts"
req GET  "story_read.php?chapter=2" "" 200 "chapter 2 unlocked by the 3x3 win"
req GET  "story_read.php?chapter=4" "" 403 "chapter 4 still locked -> 403"
req GET  "auth_me.php" "" 200 "profile readback"
echo "$OUT" | grep -o '"storyChapter":[0-9]*\|"magicBalance":[0-9]*\|"earnedTheme":"[a-z]*"' | tr '\n' ' '; echo

echo "== Logout"
req POST "auth_logout.php" '{}' 200 "logout"
req GET  "auth_me.php" "" 401 "session ended"

rm -f "$JAR"
echo; echo "$PASS passed, $FAIL failed"
[ "$FAIL" -eq 0 ]
