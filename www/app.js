/**
 * Task Desk - 個人任務工作桌
 * 純 HTML5 + CSS3 + Vanilla JavaScript 實現
 * 零付費服務、零後端、本機儲存、PWA 離線可用
 */

(function () {
  'use strict';

  // --- 預設規則對照表（作為 rules.json 備案） ---
  const DEFAULT_RULES = {
    version: 1,
    taskTypes: [
      {
        id: "deep_focus",
        name: "深度專注",
        description: "讀書、寫報告、寫程式、研讀研究",
        minMind: "mid",
        minBody: "low",
        minTime: 60,
        places: ["home", "school"],
        aiAssist: false,
        keywords: ["讀書", "報告", "寫程式", "程式", "研究", "論文", "研讀", "複習", "演算法", "架構", "專題", "code", "coding"]
      },
      {
        id: "hands_on",
        name: "動手做",
        description: "接線、組裝、測試、修繕、實驗",
        minMind: "mid",
        minBody: "mid",
        minTime: 60,
        places: ["home", "school"],
        aiAssist: false,
        keywords: ["接線", "組裝", "測試", "修繕", "實驗", "製作", "維修", "烙鐵", "模型", "焊接", "硬體", "零件"]
      },
      {
        id: "admin",
        name: "行政雜事",
        description: "寄信、填表、報名、繳費、確認",
        minMind: "low",
        minBody: "low",
        minTime: 30,
        places: ["any"],
        aiAssist: false,
        keywords: ["寄信", "填表", "報名", "繳費", "回信", "申請", "發票", "預約", "確認", "信件", "表單", "帳單", "匯款", "加選", "退選"]
      },
      {
        id: "tidy",
        name: "整理",
        description: "回訊息、整理清單、改文件、小幅備份",
        minMind: "low",
        minBody: "low",
        minTime: 30,
        places: ["any"],
        aiAssist: false,
        keywords: ["回訊息", "整理清單", "改文件", "歸檔", "分類", "刪除", "備份", "訊息", "回覆", "line", "slack", "mail"]
      },
      {
        id: "bulk_organize",
        name: "巨量整理",
        description: "大量資料、文件、筆記的整理歸納與盤點",
        minMind: "mid",
        minBody: "low",
        minTime: 60,
        places: ["home", "school"],
        aiAssist: true,
        keywords: ["整理", "歸納", "彙整", "筆記", "資料夾", "大掃除", "盤點", "清點", "大批資料", "文獻整理"]
      },
      {
        id: "creative",
        name: "創作",
        description: "畫畫、設計、發想草圖、創意構想",
        minMind: "mid",
        minBody: "low",
        minTime: 30,
        places: ["home"],
        aiAssist: false,
        keywords: ["畫畫", "設計", "發想", "繪圖", "靈感", "草圖", "作曲", "插畫", "剪輯", "剪片", "構圖"]
      },
      {
        id: "physical",
        name: "身體活動",
        description: "運動、跆拳道、跑步、健身、重訓",
        minMind: "low",
        minBody: "high",
        minTime: 30,
        places: ["any"],
        aiAssist: false,
        keywords: ["運動", "跆拳道", "跑步", "重訓", "拉筋", "健身", "散步", "游泳", "打球", "拳擊", "深蹲", "體能"]
      }
    ]
  };

  // --- 狀態與常數 ---
  const STORAGE_KEY_ITEMS = 'taskdesk_items_v1';
  const STORAGE_KEY_TOMBSTONES = 'taskdesk_tombstones_v1';
  const STORAGE_KEY_SETTINGS = 'taskdesk_settings_v1';
  const STORAGE_KEY_PROJECTS = 'taskdesk_projects_v1';
  const STORAGE_KEY_SYNC = 'taskdesk_sync_v1';
  const STORAGE_KEY_FOCUS_SESSIONS = 'taskdesk_focus_sessions_v1';
  const STORAGE_KEY_USER_STATE = 'taskdesk_user_state_v1';
  const STORAGE_KEY_LAST_FOCUS_STATE = 'taskdesk_last_focus_state_v1';
  const LAST_FOCUS_STATE_MAX_AGE_MS = 48 * 60 * 60 * 1000;

  let rules = DEFAULT_RULES;
  let items = [];
  let projects = [];
  let tombstones = {};
  let lastFocusState = null;
  let showArchivedProjects = false;

  // --- 純函式同步與資料清洗核心模組 (Sync & Schema Engine) ---
  const SyncEngine = {
    ALLOWED_BUCKETS: new Set(['inbox', 'today', 'week', 'keep', 'release']),
    ALLOWED_QUADRANTS: new Set(['q1', 'q2', 'q3', 'q4']),
    ALLOWED_SIZES: new Set(['micro', 'small', 'medium', 'large']),
    ALLOWED_ROUTINE_TRIGGERS: new Set(['recharge', 'high', 'evening', 'any']),
    ALLOWED_ROUTINE_CADENCES: new Set(['daily', 'weekly']),

    isValidIsoWeekString(str) {
      if (typeof str !== 'string') return false;
      return /^20\d{2}-W(0[1-9]|[1-4]\d|5[0-3])$/.test(str.trim());
    },

    getIsoWeekKey(date) {
      const local = date instanceof Date ? date : new Date();
      if (!Number.isFinite(local.getTime())) return null;
      // 用 UTC 計算本地日曆日期的週別，避免夏令時間改變一週的毫秒數。
      const thursday = new Date(Date.UTC(local.getFullYear(), local.getMonth(), local.getDate()));
      thursday.setUTCDate(thursday.getUTCDate() + 3 - (thursday.getUTCDay() + 6) % 7);
      const year = thursday.getUTCFullYear();
      const weekNum = Math.floor((thursday.getTime() - Date.UTC(year, 0, 1)) / 604800000) + 1;
      return `${year}-W${String(weekNum).padStart(2, '0')}`;
    },

    isRoutineStopped(item, todayStr) {
      return !!(item.isRoutine && item.routineEndDate && todayStr > item.routineEndDate);
    },

    resetRoutinesPure(itemsList, todayStr, currentWeekKey, timestamp = null) {
      if (!Array.isArray(itemsList)) return { changed: false, items: [] };
      const now = typeof timestamp === 'number' && Number.isFinite(timestamp) ? timestamp : Date.now();
      let changed = false;
      const updatedItems = itemsList.map(it => {
        if (!it || !it.isRoutine) return it;
        let itemChanged = false;
        const copy = Object.assign({}, it);

        if (this.isRoutineStopped(copy, todayStr)) {
          if (!copy.isNow) return it;
          changed = true;
          return { ...copy, isNow: false };
        }

        if (copy.routineCadence === 'weekly') {
          const dates = this.getRoutineWeekDates(copy, currentWeekKey);
          const done = dates.length >= (copy.weeklyTarget || 2);
          if (copy.lastResetWeek !== currentWeekKey || copy.done !== done
            || dates.join(',') !== (copy.weeklyCompletedDates || []).join(',')) {
            copy.weeklyCompletedDates = dates;
            copy.done = done;
            copy.doneAt = copy.done ? (copy.doneAt || now) : null;
            copy.lastResetWeek = currentWeekKey;
            itemChanged = true;
          }
        } else {
          const entry = this.sanitizeRoutineCompletions(copy.routineCompletions).find(event => event.date === todayStr);
          const done = !!entry || (!Array.isArray(copy.routineCompletions) && copy.lastResetDate === todayStr && !!copy.done);
          if (copy.lastResetDate !== todayStr || copy.done !== done) {
            copy.done = done;
            copy.doneAt = done ? (entry?.completedAt || copy.doneAt || now) : null;
            copy.lastResetDate = todayStr;
            itemChanged = true;
          }
        }

        if (copy.done && copy.isNow) {
          copy.isNow = false;
          itemChanged = true;
        }

        if (itemChanged) {
          changed = true;
          return copy;
        }
        return it;
      });
      return { changed, items: updatedItems };
    },

    isValidDateString(str) {
      if (typeof str !== 'string') return false;
      if (!/^\d{4}-\d{2}-\d{2}$/.test(str)) return false;
      const parts = str.split('-');
      const y = parseInt(parts[0], 10);
      const m = parseInt(parts[1], 10);
      const d = parseInt(parts[2], 10);
      if (y < 1970 || y > 2100 || m < 1 || m > 12 || d < 1 || d > 31) return false;
      const dt = new Date(str + 'T00:00:00Z');
      return !isNaN(dt.getTime())
        && dt.getUTCFullYear() === y
        && dt.getUTCMonth() + 1 === m
        && dt.getUTCDate() === d;
    },

    // 每個習慣每天只保留一筆完成足跡。這份歷史不會隨每日／每週進度重設而刪除。
    sanitizeRoutineCompletions(rawList) {
      if (!Array.isArray(rawList)) return [];
      const byDate = new Map();
      rawList.forEach(raw => {
        const date = typeof raw === 'string' ? raw : raw && raw.date;
        if (!this.isValidDateString(date)) return;
        const completedAt = raw && typeof raw === 'object' && Number.isFinite(raw.completedAt)
          ? raw.completedAt
          : 0;
        const previous = byDate.get(date);
        if (!previous || completedAt > previous.completedAt) {
          byDate.set(date, { date, completedAt });
        }
      });
      return Array.from(byDate.values())
        .sort((a, b) => a.date.localeCompare(b.date))
        .slice(-730);
    },

    mergeRoutineCompletions(...lists) {
      return this.sanitizeRoutineCompletions(lists.flatMap(list => Array.isArray(list) ? list : []));
    },

    getRoutineWeekDates(item, weekKey) {
      return this.sanitizeRoutineCompletions(item.routineCompletions)
        .map(entry => entry.date)
        .filter(date => this.getIsoWeekKey(new Date(`${date}T12:00:00`)) === weekKey);
    },

    // 歷史任務以「實際完成的工作節點」計數。當所有子任務完成而連帶
    // 自動完成主任務時，主任務只作為脈絡，不另外成為一筆完成紀錄。
    // 保留沒有完成子任務的獨立主任務，避免舊資料或手動紀錄被隱藏。
    getCompletedTaskHistoryRecords(itemsList) {
      if (!Array.isArray(itemsList)) return [];
      const itemById = new Map(itemsList
        .filter(item => item && typeof item.id === 'string')
        .map(item => [item.id, item]));
      const completed = itemsList.filter(item => item && !item.isRoutine && item.done && Number.isFinite(item.doneAt) && item.doneAt > 0);
      const parentsWithCompletedChildren = new Set(completed
        .filter(item => item.parentId && itemById.has(item.parentId))
        .map(item => item.parentId));

      return completed
        .filter(item => !parentsWithCompletedChildren.has(item.id))
        .map(item => ({
          item,
          timestamp: item.doneAt,
          parent: item.parentId ? itemById.get(item.parentId) || null : null
        }))
        .sort((a, b) => b.timestamp - a.timestamp);
    },

    sanitizeLastFocusState(raw) {
      if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
      const taskId = typeof raw.taskId === 'string' ? raw.taskId.trim().slice(0, 120) : '';
      const endedAt = Number.isFinite(raw.endedAt) && raw.endedAt > 0 ? raw.endedAt : 0;
      if (!taskId || !endedAt) return null;
      return {
        taskId,
        note: typeof raw.note === 'string' ? raw.note.trim().slice(0, 600) : '',
        endedAt,
        dismissedUntil: Number.isFinite(raw.dismissedUntil) && raw.dismissedUntil > 0 ? raw.dismissedUntil : null
      };
    },

    sanitizeItem(raw, generateIdFn = null) {
      if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;

      // 文字欄位 (必填)
      let text = '';
      if (typeof raw.text === 'string') text = raw.text.trim();
      else if (typeof raw.title === 'string') text = raw.title.trim();
      else if (typeof raw.summary === 'string') text = raw.summary.trim();
      if (!text) return null;

      // ID (必填或以函式產生)
      let id = null;
      if (typeof raw.id === 'string' && raw.id.trim()) {
        id = raw.id.trim();
      } else if (typeof raw.id === 'number') {
        id = String(raw.id);
      } else if (typeof generateIdFn === 'function') {
        id = generateIdFn();
      } else {
        return null;
      }

      // rawId (Google Tasks 或外部來源 ID)
      let rawId = (typeof raw.rawId === 'string' && raw.rawId.trim()) ? raw.rawId.trim() : null;

      // 備註
      let notes = (typeof raw.notes === 'string') ? raw.notes : '';

      // 完成狀態
      const done = !!raw.done;

      // 時間戳記正規化 (有限正整數或 null)
      const parseTimestamp = (val) => {
        if (typeof val === 'number' && Number.isFinite(val)) return Math.max(0, Math.floor(val));
        if (typeof val === 'string' && /^\d+$/.test(val)) {
          const n = parseInt(val, 10);
          if (Number.isFinite(n)) return Math.max(0, n);
        }
        if (typeof val === 'string' && val.trim()) {
          const parsed = Date.parse(val.trim());
          if (Number.isFinite(parsed)) return Math.max(0, parsed);
        }
        return null;
      };

      const createdAt = parseTimestamp(raw.createdAt);
      const updatedAt = parseTimestamp(raw.updatedAt);
      const doneAt = done ? parseTimestamp(raw.doneAt) : null;
      const deletedAt = parseTimestamp(raw.deletedAt);

      // deadline (僅接受 YYYY-MM-DD，惡意字串或格式錯誤一律轉為 null)
      let deadline = null;
      if (typeof raw.deadline === 'string' && this.isValidDateString(raw.deadline.trim())) {
        deadline = raw.deadline.trim();
      }

      // 工作桌桶子列舉
      let bucket = 'inbox';
      if (typeof raw.bucket === 'string' && this.ALLOWED_BUCKETS.has(raw.bucket.trim().toLowerCase())) {
        bucket = raw.bucket.trim().toLowerCase();
      }

      // 尺寸列舉
      let size = 'small';
      if (typeof raw.size === 'string' && this.ALLOWED_SIZES.has(raw.size.trim().toLowerCase())) {
        size = raw.size.trim().toLowerCase();
      }

      // 象限
      let manualQuadrant = null;
      if (typeof raw.manualQuadrant === 'string' && this.ALLOWED_QUADRANTS.has(raw.manualQuadrant.trim().toLowerCase())) {
        manualQuadrant = raw.manualQuadrant.trim().toLowerCase();
      }
      let quadrant = manualQuadrant || 'q2';
      if (typeof raw.quadrant === 'string' && this.ALLOWED_QUADRANTS.has(raw.quadrant.trim().toLowerCase())) {
        quadrant = raw.quadrant.trim().toLowerCase();
      }

      // 習慣設定
      const isRoutine = !!raw.isRoutine;
      const routineEndDate = isRoutine && typeof raw.routineEndDate === 'string'
        && this.isValidDateString(raw.routineEndDate.trim()) ? raw.routineEndDate.trim() : null;
      const routineEndDateUpdatedAt = parseTimestamp(raw.routineEndDateUpdatedAt);
      let routineTrigger = 'recharge';
      if (typeof raw.routineTrigger === 'string' && this.ALLOWED_ROUTINE_TRIGGERS.has(raw.routineTrigger.trim().toLowerCase())) {
        routineTrigger = raw.routineTrigger.trim().toLowerCase();
      }
      let routineCadence = 'daily';
      if (typeof raw.routineCadence === 'string' && this.ALLOWED_ROUTINE_CADENCES.has(raw.routineCadence.trim().toLowerCase())) {
        routineCadence = raw.routineCadence.trim().toLowerCase();
      }
      let lastResetDate = null;
      if (typeof raw.lastResetDate === 'string' && this.isValidDateString(raw.lastResetDate.trim())) {
        lastResetDate = raw.lastResetDate.trim();
      }
      let weeklyTarget = 2;
      if (typeof raw.weeklyTarget === 'number' && Number.isFinite(raw.weeklyTarget) && raw.weeklyTarget >= 1 && raw.weeklyTarget <= 7) {
        weeklyTarget = Math.floor(raw.weeklyTarget);
      }
      let weeklyCompletedDates = [];
      if (Array.isArray(raw.weeklyCompletedDates)) {
        weeklyCompletedDates = raw.weeklyCompletedDates
          .filter(d => typeof d === 'string' && this.isValidDateString(d.trim()))
          .map(d => d.trim())
          .slice(0, 14);
      }
      // 舊版沒有獨立足跡時，將仍可取得的本週／當日資料升級為歷史事件。
      let routineCompletions = this.sanitizeRoutineCompletions(raw.routineCompletions);
      const legacyRoutineDates = weeklyCompletedDates.slice();
      if (isRoutine && routineCadence !== 'weekly' && done && lastResetDate) {
        legacyRoutineDates.push(lastResetDate);
      }
      routineCompletions = this.mergeRoutineCompletions(routineCompletions, legacyRoutineDates);
      let lastResetWeek = null;
      if (typeof raw.lastResetWeek === 'string' && this.isValidIsoWeekString(raw.lastResetWeek.trim())) {
        lastResetWeek = raw.lastResetWeek.trim();
      }

      // 其它屬性
      const isNow = !!raw.isNow && !done;
      const parentId = (typeof raw.parentId === 'string' && raw.parentId.trim()) ? raw.parentId.trim() : null;
      const projectId = (typeof raw.projectId === 'string' && raw.projectId.trim()) ? raw.projectId.trim().slice(0, 120) : null;
      const typeId = (typeof raw.typeId === 'string' && raw.typeId.trim()) ? raw.typeId.trim().slice(0, 50) : null;
      const typeSource = (typeof raw.typeSource === 'string') ? raw.typeSource.slice(0, 20) : 'rule';
      const aiGenerated = !!raw.aiGenerated;
      const order = (typeof raw.order === 'number' && Number.isFinite(raw.order))
        ? raw.order
        : (typeof raw.position === 'number' && Number.isFinite(raw.position) ? raw.position : null);

      return {
        id,
        rawId,
        text,
        notes,
        done,
        doneAt,
        createdAt: createdAt !== null ? createdAt : (updatedAt !== null ? updatedAt : 0),
        updatedAt: updatedAt !== null ? updatedAt : (createdAt !== null ? createdAt : 0),
        deletedAt,
        deadline,
        bucket: isRoutine ? 'routine' : bucket,
        size,
        quadrant,
        manualQuadrant,
        isNow,
        isRoutine,
        routineTrigger,
        routineCadence,
        routineEndDate,
        routineEndDateUpdatedAt,
        lastResetDate,
        weeklyTarget,
        weeklyCompletedDates,
        lastResetWeek,
        routineCompletions,
        parentId: isRoutine ? null : parentId,
        projectId,
        typeId,
        typeSource,
        aiGenerated,
        order
      };
    },

    sanitizeItems(rawList, generateIdFn = null) {
      if (!Array.isArray(rawList)) return [];
      const result = [];
      const seenIds = new Set();
      for (const item of rawList) {
        const sanitized = this.sanitizeItem(item, generateIdFn);
        if (sanitized && !seenIds.has(sanitized.id)) {
          seenIds.add(sanitized.id);
          result.push(sanitized);
        }
      }
      this.normalizeTaskRelations(result);
      return result;
    },

    normalizeTaskRelations(itemsList) {
      const itemById = new Map(itemsList.map(item => [item.id, item]));
      itemsList.forEach(item => {
        if (item.isRoutine) {
          item.bucket = 'routine';
          item.parentId = null;
          return;
        }
        if (!this.ALLOWED_BUCKETS.has(item.bucket)) item.bucket = 'inbox';
        const parent = itemById.get(item.parentId);
        if (parent && parent.isRoutine) item.parentId = null;
        else if (parent && this.ALLOWED_BUCKETS.has(parent.bucket)) item.bucket = parent.bucket;
      });
    },

    sanitizeMilestone(raw, generateIdFn = null) {
      if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
      const title = typeof raw.title === 'string' ? raw.title.trim().slice(0, 200) : '';
      if (!title) return null;
      const id = typeof raw.id === 'string' && raw.id.trim()
        ? raw.id.trim().slice(0, 120)
        : (typeof generateIdFn === 'function' ? generateIdFn() : null);
      if (!id) return null;
      const deadline = typeof raw.deadline === 'string' && this.isValidDateString(raw.deadline.trim())
        ? raw.deadline.trim()
        : null;
      return {
        id,
        title,
        deadline,
        done: !!raw.done,
        inboxItemId: typeof raw.inboxItemId === 'string' && raw.inboxItemId.trim()
          ? raw.inboxItemId.trim().slice(0, 120)
          : null,
        order: typeof raw.order === 'number' && Number.isFinite(raw.order) ? Math.max(0, Math.floor(raw.order)) : 0
      };
    },

    sanitizeProject(raw, generateIdFn = null) {
      if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
      const name = typeof raw.name === 'string' ? raw.name.trim().slice(0, 200) : '';
      if (!name) return null;
      const id = typeof raw.id === 'string' && raw.id.trim()
        ? raw.id.trim().slice(0, 120)
        : (typeof generateIdFn === 'function' ? generateIdFn() : null);
      if (!id) return null;
      const date = (value) => typeof value === 'string' && this.isValidDateString(value.trim()) ? value.trim() : null;
      const milestones = Array.isArray(raw.milestones)
        ? raw.milestones.map(m => this.sanitizeMilestone(m, generateIdFn)).filter(Boolean)
        : [];
      return {
        id,
        name,
        description: typeof raw.description === 'string' ? raw.description.slice(0, 4000) : '',
        startDate: date(raw.startDate),
        deadline: date(raw.deadline),
        archived: !!raw.archived,
        createdAt: typeof raw.createdAt === 'number' && Number.isFinite(raw.createdAt) ? Math.max(0, Math.floor(raw.createdAt)) : 0,
        updatedAt: typeof raw.updatedAt === 'number' && Number.isFinite(raw.updatedAt) ? Math.max(0, Math.floor(raw.updatedAt)) : 0,
        milestones
      };
    },

    sanitizeProjects(rawList, generateIdFn = null) {
      if (!Array.isArray(rawList)) return [];
      const seen = new Set();
      return rawList.map(project => this.sanitizeProject(project, generateIdFn)).filter(project => {
        if (!project || seen.has(project.id)) return false;
        seen.add(project.id);
        return true;
      });
    },

    mergeProjects(localList, remoteList) {
      const merged = new Map();
      const add = (rawProject) => {
        const project = this.sanitizeProject(rawProject);
        if (!project) return;
        const existing = merged.get(project.id);
        if (!existing) {
          merged.set(project.id, project);
          return;
        }
        const existingTime = Math.max(existing.updatedAt || 0, existing.createdAt || 0);
        const projectTime = Math.max(project.updatedAt || 0, project.createdAt || 0);
        if (projectTime > existingTime || (projectTime === existingTime && JSON.stringify(project) > JSON.stringify(existing))) {
          merged.set(project.id, project);
        }
      };
      this.sanitizeProjects(localList).forEach(add);
      this.sanitizeProjects(remoteList).forEach(add);
      return Array.from(merged.values())
        .sort((a, b) => Math.max(b.updatedAt || 0, b.createdAt || 0) - Math.max(a.updatedAt || 0, a.createdAt || 0));
    },

    getProjectProgress(project, projectItems = []) {
      const milestones = project && Array.isArray(project.milestones) ? project.milestones : [];
      if (milestones.length > 0) {
        const done = milestones.filter(m => m.done).length;
        return { done, total: milestones.length, percent: Math.round((done / milestones.length) * 100) };
      }
      const active = projectItems.filter(item => !item.done);
      const done = projectItems.length - active.length;
      return { done, total: projectItems.length, percent: projectItems.length ? Math.round((done / projectItems.length) * 100) : 0 };
    },

    getProjectTimeStats(projectId, sessions, items, startDate = null, endDate = null) {
      const itemIds = new Set((Array.isArray(items) ? items : [])
        .filter(item => item && item.projectId === projectId)
        .map(item => item.id));
      const start = startDate ? Date.parse(`${startDate}T00:00:00`) : -Infinity;
      const end = endDate ? Date.parse(`${endDate}T23:59:59.999`) : Infinity;
      const filtered = (Array.isArray(sessions) ? sessions : []).filter(session => {
        const at = session && (session.startedAt || session.endedAt);
        return session && itemIds.has(session.taskId) && at >= start && at <= end;
      });
      const totalSeconds = filtered.reduce((sum, session) => sum + (session.elapsedSeconds || 0), 0);
      return { totalSeconds, totalMinutes: Math.round((totalSeconds / 60) * 10) / 10, sessions: filtered };
    },

    sanitizeTombstones(raw) {
      const result = {};
      if (!raw) return result;
      if (Array.isArray(raw)) {
        for (const item of raw) {
          if (item && typeof item === 'object') {
            const id = (typeof item.id === 'string') ? item.id.trim() : null;
            const time = (typeof item.deletedAt === 'number' && Number.isFinite(item.deletedAt))
              ? Math.max(0, Math.floor(item.deletedAt))
              : ((typeof item.time === 'number' && Number.isFinite(item.time)) ? Math.max(0, Math.floor(item.time)) : null);
            if (id && time !== null) {
              result[id] = Math.max(result[id] || 0, time);
            }
          }
        }
      } else if (typeof raw === 'object') {
        for (const [id, val] of Object.entries(raw)) {
          if (typeof id === 'string' && id.trim()) {
            const cleanId = id.trim();
            let time = null;
            if (typeof val === 'number' && Number.isFinite(val)) {
              time = Math.max(0, Math.floor(val));
            } else if (val && typeof val === 'object' && typeof val.deletedAt === 'number' && Number.isFinite(val.deletedAt)) {
              time = Math.max(0, Math.floor(val.deletedAt));
            }
            if (time !== null) {
              result[cleanId] = Math.max(result[cleanId] || 0, time);
            }
          }
        }
      }
      return result;
    },

    sanitizeSettings(raw) {
      if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
      const clean = {};
      clean.todaySmallLimit = (typeof raw.todaySmallLimit === 'number' && Number.isFinite(raw.todaySmallLimit) && raw.todaySmallLimit > 0)
        ? Math.floor(raw.todaySmallLimit) : 3;
      clean.weekMediumLargeLimit = (typeof raw.weekMediumLargeLimit === 'number' && Number.isFinite(raw.weekMediumLargeLimit) && raw.weekMediumLargeLimit > 0)
        ? Math.floor(raw.weekMediumLargeLimit) : 3;
      clean.weekLimit = clean.weekMediumLargeLimit;
      const allowedThemes = ['dark', 'light', 'amoled', 'mono'];
      clean.theme = (typeof raw.theme === 'string' && allowedThemes.includes(raw.theme)) ? raw.theme : 'dark';
      clean.safeTop = (typeof raw.safeTop === 'number' && Number.isFinite(raw.safeTop) && raw.safeTop >= 0 && raw.safeTop <= 200)
        ? Math.floor(raw.safeTop) : 56;
      clean.includeKeepInConsult = !!raw.includeKeepInConsult;
      clean.simpleMode = !!raw.simpleMode;
      if (Object.prototype.hasOwnProperty.call(raw, 'pinLock')) {
        clean.pinLock = !!raw.pinLock;
      }
      if (Object.prototype.hasOwnProperty.call(raw, 'pinHash')) {
        clean.pinHash = (typeof raw.pinHash === 'string') ? raw.pinHash.slice(0, 128) : '';
      }
      clean.focusLockEnabled = raw.focusLockEnabled !== false;
      clean.notificationsEnabled = raw.notificationsEnabled !== false;
      const sanitizeNotificationTimes = (values, fallback = []) => Array.isArray(values)
        ? Array.from(new Set(values.filter(time => typeof time === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(time)))).slice(0, 12)
        : fallback;
      clean.notificationTimes = sanitizeNotificationTimes(raw.notificationTimes, ['10:00']);
      if (clean.notificationTimes.length === 0) clean.notificationTimes = ['10:00'];
      clean.routineNotificationTimes = sanitizeNotificationTimes(raw.routineNotificationTimes);
      clean.todayTaskNotificationTimes = sanitizeNotificationTimes(raw.todayTaskNotificationTimes);
      clean.weekTaskNotificationTimes = sanitizeNotificationTimes(raw.weekTaskNotificationTimes);
      if (typeof raw.updatedAt === 'number' && Number.isFinite(raw.updatedAt)) {
        clean.updatedAt = Math.floor(raw.updatedAt);
      }
      return clean;
    },

    getPortableSettings(raw) {
      const clean = this.sanitizeSettings(raw);
      if (!clean) return null;
      delete clean.pinLock;
      delete clean.pinHash;
      return clean;
    },

    sanitizeFocusSession(raw) {
      if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
      const parseTimestamp = (val) => {
        if (typeof val === 'number' && Number.isFinite(val)) return Math.max(0, Math.floor(val));
        if (typeof val === 'string' && /^\d+$/.test(val)) {
          const n = parseInt(val, 10);
          return Number.isFinite(n) ? Math.max(0, n) : null;
        }
        if (typeof val === 'string' && val.trim()) {
          const parsed = Date.parse(val.trim());
          return Number.isFinite(parsed) ? Math.max(0, parsed) : null;
        }
        return null;
      };
      const id = typeof raw.id === 'string' && raw.id.trim()
        ? raw.id.trim().slice(0, 120)
        : null;
      const startedAt = parseTimestamp(raw.startedAt);
      const endedAt = parseTimestamp(raw.endedAt);
      if (!id || (!startedAt && !endedAt)) return null;
      const elapsedSeconds = typeof raw.elapsedSeconds === 'number' && Number.isFinite(raw.elapsedSeconds)
        ? Math.max(0, Math.floor(raw.elapsedSeconds))
        : 0;
      const allowedStatuses = new Set(['COMPLETED', 'ABORTED_TOO_LARGE', 'ABORTED_POSTPONE', 'ABORTED_QUIT']);
      const status = typeof raw.status === 'string' && allowedStatuses.has(raw.status)
        ? raw.status
        : 'COMPLETED';
      return {
        id,
        taskId: typeof raw.taskId === 'string' ? raw.taskId.slice(0, 120) : null,
        taskText: typeof raw.taskText === 'string' ? raw.taskText.slice(0, 300) : '未知任務',
        startedAt: startedAt || endedAt || 0,
        endedAt: endedAt || startedAt || 0,
        elapsedSeconds,
        elapsedMinutes: typeof raw.elapsedMinutes === 'number' && Number.isFinite(raw.elapsedMinutes)
          ? Math.max(0, Math.round(raw.elapsedMinutes * 10) / 10)
          : Math.round((elapsedSeconds / 60) * 10) / 10,
        status,
        reason: typeof raw.reason === 'string' ? raw.reason.slice(0, 120) : '',
        note: typeof raw.note === 'string' ? raw.note.slice(0, 500) : ''
      };
    },

    sanitizeFocusSessions(rawList) {
      if (!Array.isArray(rawList)) return [];
      return rawList
        .map(session => this.sanitizeFocusSession(session))
        .filter(Boolean)
        .sort((a, b) => (b.endedAt || b.startedAt || 0) - (a.endedAt || a.startedAt || 0))
        .slice(0, 500);
    },

    mergeFocusSessions(localList, remoteList) {
      const merged = new Map();
      this.sanitizeFocusSessions(localList).forEach(session => merged.set(session.id, session));
      this.sanitizeFocusSessions(remoteList).forEach(session => {
        const existing = merged.get(session.id);
        const existingTime = existing ? Math.max(existing.endedAt || 0, existing.startedAt || 0) : -1;
        const sessionTime = Math.max(session.endedAt || 0, session.startedAt || 0);
        if (!existing || sessionTime >= existingTime) {
          merged.set(session.id, session);
        }
      });
      return Array.from(merged.values())
        .sort((a, b) => (b.endedAt || b.startedAt || 0) - (a.endedAt || a.startedAt || 0))
        .slice(0, 500);
    },

    defaultTieBreaker(a, b) {
      const strA = JSON.stringify([a.id, a.text, a.updatedAt, a.done, a.bucket, a.routineEndDate, a.routineEndDateUpdatedAt]);
      const strB = JSON.stringify([b.id, b.text, b.updatedAt, b.done, b.bucket, b.routineEndDate, b.routineEndDateUpdatedAt]);
      if (strA > strB) return 1;
      if (strA < strB) return -1;
      return 0;
    },

    smartMergeData(localData, remoteData, options = {}) {
      const localList = (localData && Array.isArray(localData.items)) ? localData.items : (Array.isArray(localData) ? localData : []);
      const remoteList = (remoteData && Array.isArray(remoteData.items)) ? remoteData.items : (Array.isArray(remoteData) ? remoteData : []);

      const localTombstones = this.sanitizeTombstones(localData && localData.tombstones);
      const remoteTombstones = this.sanitizeTombstones(remoteData && remoteData.tombstones);

      // 1. 合併 tombstones
      const mergedTombstones = Object.assign({}, localTombstones);
      for (const [id, rTime] of Object.entries(remoteTombstones)) {
        mergedTombstones[id] = Math.max(mergedTombstones[id] || 0, rTime);
      }

      for (const it of localList) {
        if (it && it.id && it.deletedAt) {
          mergedTombstones[it.id] = Math.max(mergedTombstones[it.id] || 0, it.deletedAt);
        }
      }
      for (const it of remoteList) {
        if (it && it.id && it.deletedAt) {
          mergedTombstones[it.id] = Math.max(mergedTombstones[it.id] || 0, it.deletedAt);
        }
      }

      // 2. 本地項目加載至 Map（以穩定唯一 ID 為 key）
      const itemMap = new Map();
      for (const rawIt of localList) {
        const it = this.sanitizeItem(rawIt);
        if (!it || !it.id) continue;
        const itTime = Math.max(it.updatedAt || 0, it.createdAt || 0);
        const tombTime = mergedTombstones[it.id];
        if (tombTime && tombTime >= itTime) {
          continue; // 維持刪除
        }
        if (tombTime && itTime > tombTime) {
          delete mergedTombstones[it.id]; // 本地較新修改勝出
        }
        itemMap.set(it.id, it);
      }

      // 3. 遠端項目合併
      for (const rawRIt of remoteList) {
        const rIt = this.sanitizeItem(rawRIt);
        if (!rIt || !rIt.id) continue;
        const rTime = Math.max(rIt.updatedAt || 0, rIt.createdAt || 0);
        const tombTime = mergedTombstones[rIt.id];

        if (tombTime && tombTime >= rTime) {
          continue; // 刪除勝出，不復活
        }
        if (tombTime && rTime > tombTime) {
          delete mergedTombstones[rIt.id]; // 遠端較新修改勝出
        }

        if (!itemMap.has(rIt.id)) {
          // 本機不存在此 ID：加入（完全不使用標題模糊比對！）
          itemMap.set(rIt.id, rIt);
        } else {
          // 兩端 ID 相同：進行智慧欄位與時間戳融合
          const localIt = itemMap.get(rIt.id);
          const localTime = Math.max(localIt.updatedAt || 0, localIt.createdAt || 0);
          const remoteTime = Math.max(rIt.updatedAt || 0, rIt.createdAt || 0);

          let newerObj;
          let olderObj;
          if (remoteTime > localTime) {
            newerObj = rIt;
            olderObj = localIt;
          } else if (localTime > remoteTime) {
            newerObj = localIt;
            olderObj = rIt;
          } else {
            // 時間戳完全相同：使用穩定且可重現的 tie-breaker
            const tieBreaker = options.tieBreaker || this.defaultTieBreaker;
            if (tieBreaker(localIt, rIt) >= 0) {
              newerObj = localIt;
              olderObj = rIt;
            } else {
              newerObj = rIt;
              olderObj = localIt;
            }
          }

          // 判定完成狀態 (done & doneAt)
          let resolvedDone = false;
          let resolvedDoneAt = null;

          if (localIt.done === rIt.done) {
            resolvedDone = !!localIt.done;
            resolvedDoneAt = resolvedDone
              ? (newerObj.doneAt || olderObj.doneAt || Math.max(localIt.doneAt || 0, rIt.doneAt || 0) || null)
              : null;
          } else {
            const doneItem = localIt.done ? localIt : rIt;
            const undoneItem = localIt.done ? rIt : localIt;
            const doneActionTime = Math.max(doneItem.doneAt || 0, doneItem.updatedAt || 0, doneItem.createdAt || 0);
            const undoneActionTime = Math.max(undoneItem.updatedAt || 0, undoneItem.createdAt || 0);

            if (doneActionTime >= undoneActionTime) {
              resolvedDone = true;
              resolvedDoneAt = doneItem.doneAt || doneActionTime;
            } else {
              resolvedDone = false;
              resolvedDoneAt = null;
            }
          }

          // 保留有效的工作桌桶子
          let resolvedBucket = newerObj.bucket || olderObj.bucket || 'inbox';
          if (resolvedBucket === 'inbox' && (olderObj.bucket === 'today' || olderObj.bucket === 'week' || olderObj.bucket === 'keep' || olderObj.bucket === 'release')) {
            if (remoteTime === localTime || !newerObj.updatedAt) {
              resolvedBucket = olderObj.bucket;
            }
          }

          // 保留兩端實際操作時間，絕對不用 Date.now() 覆寫！
          const resolvedUpdatedAt = Math.max(localIt.updatedAt || 0, rIt.updatedAt || 0, localIt.createdAt || 0, rIt.createdAt || 0);

          let mergedWeeklyCompletedDates = undefined;
          if (Array.isArray(olderObj.weeklyCompletedDates) || Array.isArray(newerObj.weeklyCompletedDates)) {
            const setDates = new Set([
              ...(Array.isArray(olderObj.weeklyCompletedDates) ? olderObj.weeklyCompletedDates : []),
              ...(Array.isArray(newerObj.weeklyCompletedDates) ? newerObj.weeklyCompletedDates : [])
            ]);
            mergedWeeklyCompletedDates = Array.from(setDates)
              .filter(d => typeof d === 'string' && SyncEngine.isValidDateString(d))
              .sort();
          }
          const mergedRoutineCompletions = this.mergeRoutineCompletions(
            olderObj.routineCompletions,
            newerObj.routineCompletions,
            olderObj.weeklyCompletedDates,
            newerObj.weeklyCompletedDates
          );
          const endDateSource = (olderObj.routineEndDateUpdatedAt ?? 0) > (newerObj.routineEndDateUpdatedAt ?? 0)
            ? olderObj : newerObj;

          const mergedItem = Object.assign({}, olderObj, newerObj, {
            id: localIt.id,
            rawId: newerObj.rawId || olderObj.rawId || null,
            done: resolvedDone,
            doneAt: resolvedDoneAt,
            updatedAt: resolvedUpdatedAt,
            bucket: resolvedBucket,
            text: (newerObj.text && newerObj.text.trim()) ? newerObj.text : olderObj.text,
            notes: (newerObj.notes !== undefined && newerObj.notes !== null) ? newerObj.notes : (olderObj.notes || ''),
            size: newerObj.size || olderObj.size || 'small',
            deadline: (newerObj.deadline !== undefined) ? newerObj.deadline : olderObj.deadline,
            manualQuadrant: (newerObj.manualQuadrant !== undefined) ? newerObj.manualQuadrant : olderObj.manualQuadrant,
            quadrant: newerObj.quadrant || olderObj.quadrant || 'q2',
            typeId: newerObj.typeId || olderObj.typeId || null,
            parentId: (newerObj.parentId !== undefined) ? newerObj.parentId : olderObj.parentId,
            isNow: (resolvedDone ? false : (newerObj.isNow !== undefined ? newerObj.isNow : olderObj.isNow)),
            weeklyTarget: newerObj.weeklyTarget || olderObj.weeklyTarget || 2,
            weeklyCompletedDates: mergedWeeklyCompletedDates !== undefined ? mergedWeeklyCompletedDates : (newerObj.weeklyCompletedDates || olderObj.weeklyCompletedDates || []),
            lastResetWeek: newerObj.lastResetWeek || olderObj.lastResetWeek || null,
            routineCompletions: mergedRoutineCompletions,
            routineEndDate: newerObj.isRoutine ? endDateSource.routineEndDate : null,
            routineEndDateUpdatedAt: endDateSource.routineEndDateUpdatedAt,
            order: newerObj.order !== undefined ? newerObj.order : olderObj.order
          });

          itemMap.set(localIt.id, mergedItem);
        }
      }

      // 4. 維護子任務與母任務狀態聯動
      const mergedList = Array.from(itemMap.values());
      this.normalizeTaskRelations(mergedList);
      const parentMap = new Map();
      for (const it of mergedList) {
        if (!it.parentId) parentMap.set(it.id, it);
      }
      for (const it of mergedList) {
        if (it.parentId && parentMap.has(it.parentId)) {
          const parent = parentMap.get(it.parentId);
          if (parent.done && !it.done) {
            it.done = true;
            it.doneAt = parent.doneAt || it.doneAt || parent.updatedAt;
          }
        }
      }

      return {
        items: mergedList,
        tombstones: mergedTombstones
      };
    },

    smartMergeItems(localList, remoteList, options = {}) {
      const res = this.smartMergeData({ items: localList, tombstones: {} }, { items: remoteList, tombstones: {} }, options);
      return res.items;
    }
  };
  let currentUserState = {
    energy: 'high', // 'high' | 'low'
    flow: 'smooth', // 'smooth' | 'stuck'
    updatedAt: 0
  };
  let ambientCandidates = [];
  let ambientCurrentIndex = 0;
  let ambientDismissed = false;
  let isCaptureRoutineActive = false;
  let settings = {
    todaySmallLimit: 3,
    weekMediumLargeLimit: 3,
    weekLimit: 3, // 相容舊版
    theme: 'dark',
    safeTop: 56,
    includeKeepInConsult: false,
    simpleMode: false,
    pinLock: false,
    pinHash: '',
    focusLockEnabled: true,
    notificationsEnabled: true,
    notificationTimes: ['10:00'],
    routineNotificationTimes: [],
    todayTaskNotificationTimes: [],
    weekTaskNotificationTimes: []
  };

  let activeWorkbench = 'today'; // 'today' | 'week'

  // 專注鎖定與 Kairos 沉浸引擎狀態 (v2.0)
  let focusTimerInterval = null;
  let activeFocusTaskId = null;
  let focusRemainingSeconds = 25 * 60;
  let guardianExtensionOnline = false;
  let kairosSession = {
    status: 'IDLE', // 'IDLE' | 'FOCUSING' | 'PAUSED'
    taskId: null,
    elapsedSeconds: 0,
    startedAt: null,
    accumulatedSeconds: 0,
    currentSliceStart: null,
    pauseResumeNote: ''
  };

  let syncConfig = {
    githubToken: '',
    gistId: '',
    lastSyncTime: null
  };

  // 狀態諮詢會話狀態
  let consultState = {
    selectedPlace: 'home',
    selectedBody: 'mid',
    selectedMind: 'mid',
    selectedTime: 30,
    selectedLater: 'none',
    candidates: [],
    turnsRemaining: 5,
    chatHistory: []
  };

  // 記錄正在 AI 猜測中的卡片 ID
  const analyzingItemIds = new Set();

  // --- 初始化流程 ---
  async function init() {
    loadSettings();
    loadUserState();
    loadSyncConfig();
    applyTheme(settings.theme);
    applyExperienceMode();
    applyPlatformVisibility();
    applySafeTop(settings.safeTop);
    loadItems();
    loadProjects();
    loadLastFocusState();
    checkAndResetRoutines();
    await loadRules();
    setupEventListeners();
    setupPWA();
    renderAll();
    syncAndroidNotifications();
    scheduleRoutineDayRefresh();
    checkLockOnStartup();
    checkStartupStatePrompt();
  }

  // --- 載入與儲存 ---
  function loadSettings() {
    try {
      const saved = localStorage.getItem(STORAGE_KEY_SETTINGS);
      if (saved) {
        const parsed = JSON.parse(saved);
        settings = Object.assign({}, settings, parsed);
        // 向前相容既有設定
        if (typeof parsed.todaySmallLimit !== 'number') {
          settings.todaySmallLimit = 3;
        }
        if (typeof parsed.weekMediumLargeLimit !== 'number') {
          settings.weekMediumLargeLimit = typeof parsed.weekLimit === 'number' ? parsed.weekLimit : 3;
        }
        if (parsed.focusLockEnabled !== undefined) {
          settings.focusLockEnabled = parsed.focusLockEnabled;
        }
        settings.notificationsEnabled = parsed.notificationsEnabled !== false;
        settings.notificationTimes = Array.isArray(parsed.notificationTimes)
          ? parsed.notificationTimes.filter(time => typeof time === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(time)).slice(0, 12)
          : ['10:00'];
        if (settings.notificationTimes.length === 0) settings.notificationTimes = ['10:00'];
        settings.routineNotificationTimes = Array.isArray(parsed.routineNotificationTimes)
          ? [...new Set(parsed.routineNotificationTimes.filter(time => typeof time === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(time)))].slice(0, 12)
          : [];
        settings.todayTaskNotificationTimes = Array.isArray(parsed.todayTaskNotificationTimes)
          ? [...new Set(parsed.todayTaskNotificationTimes.filter(time => typeof time === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(time)))].slice(0, 12)
          : [];
        settings.weekTaskNotificationTimes = Array.isArray(parsed.weekTaskNotificationTimes)
          ? [...new Set(parsed.weekTaskNotificationTimes.filter(time => typeof time === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(time)))].slice(0, 12)
          : [];
      }
    } catch (e) {
      console.warn('載入設定失敗:', e);
    }
  }

  function saveSettings() {
    try {
      localStorage.setItem(STORAGE_KEY_SETTINGS, JSON.stringify(settings));
    } catch (e) {
      console.error('儲存設定失敗:', e);
    }
  }

  function getLocalNotificationsPlugin() {
      if (window.capacitorLocalNotifications && window.capacitorLocalNotifications.LocalNotifications) {
        return window.capacitorLocalNotifications.LocalNotifications;
      }
      return window.Capacitor && window.Capacitor.Plugins
        ? window.Capacitor.Plugins.LocalNotifications
        : null;
    }

    function getNotificationSummary() {
      const pending = items.filter(item => !item.done && !item.isRoutine
        && (item.bucket === 'today' || item.bucket === 'week'));
      const today = pending.filter(item => item.bucket === 'today');
      const week = pending.filter(item => item.bucket === 'week');
      const now = new Date();
      const soon = pending.filter(item => {
        if (!item.deadline) return false;
        const deadline = new Date(`${item.deadline}T23:59:59`);
        const diffDays = Math.ceil((deadline.getTime() - now.getTime()) / 86400000);
        return diffDays <= 2;
      });
      const groups = [];
      if (today.length) groups.push(`今日 ${today.length} 件`);
      if (week.length) groups.push(`本週 ${week.length} 件`);
      if (soon.length) groups.push(`快截止 ${soon.length} 件`);
      const projectAlerts = projects.filter(project => {
        if (project.archived || !project.deadline) return false;
        const deadline = new Date(`${project.deadline}T23:59:59`);
        return Math.ceil((deadline.getTime() - now.getTime()) / 86400000) <= 7;
      });
      const milestoneAlerts = projects.reduce((count, project) => count + (project.archived ? 0 : project.milestones.filter(milestone => {
        if (milestone.done || !milestone.deadline) return false;
        const deadline = new Date(`${milestone.deadline}T23:59:59`);
        return Math.ceil((deadline.getTime() - now.getTime()) / 86400000) <= 7;
      }).length), 0);
      if (projectAlerts.length || milestoneAlerts) {
        groups.push(`專案回顧 ${projectAlerts.length + milestoneAlerts} 件`);
      }
      return groups.length ? groups.join('、') : '目前沒有需要提醒的任務';
    }

    function getRoutineNotificationBody(routines) {
      if (routines.length === 0) return null;
      const names = routines.slice(0, 3).map(item => item.text);
      const extra = routines.length > names.length ? `，另 ${routines.length - names.length} 項` : '';
      return `${names.join('、')}${extra}`;
    }

    function getTodayTasksNotification() {
      return getRemainingTasksNotification('today', '今天');
    }

    function getWeekTasksNotification() {
      return getRemainingTasksNotification('week', '本週');
    }

    function getRemainingTasksNotification(bucket, label) {
      const tasks = items.filter(item => !item.done && !item.parentId && item.bucket === bucket && !item.isRoutine);
      if (tasks.length === 0) return null;
      const names = tasks.slice(0, 4).map(item => item.text);
      const extra = tasks.length > names.length ? `，另 ${tasks.length - names.length} 件` : '';
      return `${label}尚餘：${names.join('、')}${extra}`;
    }

  const routineReminderWindow = 30;
  const routineReminderBaseId = 920000;
  const reminderSlots = 12;
  let notificationSync = Promise.resolve();

  function syncAndroidNotifications() {
    notificationSync = notificationSync.then(scheduleAndroidNotifications);
    return notificationSync;
  }

  function getRoutineReminderSchedule(times, now = new Date()) {
    const today = getTodayDateStr(now);
    const pending = items.filter(item => item.isRoutine && !item.done
      && !SyncEngine.isRoutineStopped(item, today) && !hasRoutineCompletionOnDate(item, today));
    const recurring = pending.filter(item => !item.routineEndDate);
    const makeReminder = (id, body, schedule, time) => ({
      id,
      title: 'Task Desk 習慣提醒',
      body,
      schedule: { ...schedule, allowWhileIdle: true },
      extra: { source: 'taskdesk-routines', time }
    });
    if (!times.length || !pending.length) return [];
    if (recurring.length) {
      const body = recurring.length === pending.length
        ? getRoutineNotificationBody(recurring) : '到習慣庫查看待打卡的習慣';
      return times.map((time, index) => {
        const [hour, minute] = time.split(':').map(Number);
        return makeReminder(routineReminderBaseId + index, body, { on: { hour, minute }, repeats: true }, time);
      });
    }
    // 有停止日期的習慣使用單次提醒，避免 App 關閉時仍由系統無限重複。
    const notifications = [];
    for (let offset = 0; offset < routineReminderWindow; offset++) {
      const date = new Date(now);
      date.setDate(date.getDate() + offset);
      const body = getRoutineNotificationBody(pending.filter(item => !SyncEngine.isRoutineStopped(item, getTodayDateStr(date))));
      if (!body) break;
      times.forEach((time, index) => {
        const [hour, minute] = time.split(':').map(Number);
        const at = new Date(date);
        at.setHours(hour, minute, 0, 0);
        if (at <= now) return;
        notifications.push(makeReminder(routineReminderBaseId + offset * reminderSlots + index, body, { at }, time));
      });
    }
    return notifications;
  }

  async function scheduleAndroidNotifications() {
      const plugin = getLocalNotificationsPlugin();
      if (!plugin) return;
      try {
        const notificationIds = [910000, 930000, 940000].flatMap(base =>
          Array.from({ length: reminderSlots }, (_, index) => ({ id: base + index }))
        );
        notificationIds.push(...Array.from({ length: routineReminderWindow * reminderSlots },
          (_, index) => ({ id: routineReminderBaseId + index })));
        await plugin.cancel({ notifications: notificationIds });
        if (!settings.notificationsEnabled) return;
        const permission = await plugin.checkPermissions();
        if (permission.display !== 'granted') return;
        const notificationGroups = [
          { baseId: 910000, times: settings.notificationTimes, title: 'Task Desk 工作桌摘要', body: getNotificationSummary(), source: 'daily-summary' },
          { baseId: 930000, times: settings.todayTaskNotificationTimes, title: 'Task Desk 今天剩餘任務', body: getTodayTasksNotification(), source: 'today-tasks' },
          { baseId: 940000, times: settings.weekTaskNotificationTimes, title: 'Task Desk 本週剩餘任務', body: getWeekTasksNotification(), source: 'week-tasks' }
        ];
        const notifications = notificationGroups.flatMap(group => {
          if (!group.body) return [];
          return group.times.map((time, index) => {
            const [hour, minute] = time.split(':').map(Number);
            return {
              id: group.baseId + index,
              title: group.title,
              body: group.body,
              schedule: { on: { hour, minute }, repeats: true, allowWhileIdle: true },
              extra: { source: `taskdesk-${group.source}`, time }
            };
          });
        });
        notifications.push(...getRoutineReminderSchedule(settings.routineNotificationTimes));
        if (notifications.length) await plugin.schedule({ notifications });
      } catch (error) {
        console.error('排程 Android 通知失敗:', error);
      }
    }

  async function requestAndroidNotificationPermission() {
      const plugin = getLocalNotificationsPlugin();
      if (!plugin) return false;
      try {
        const result = await plugin.requestPermissions();
        return result.display === 'granted';
      } catch (error) {
        console.error('取得 Android 通知權限失敗:', error);
        return false;
      }
    }

  function renderNotificationTimeGroup(settingKey, containerId) {
      const container = document.getElementById(containerId);
      if (!container) return;
      container.innerHTML = '';
      const times = settings[settingKey] || [];
      times.forEach((time, index) => {
        const row = document.createElement('div');
        row.style.cssText = 'display:flex; gap:8px; align-items:center; margin-top:6px;';
        const input = document.createElement('input');
        input.type = 'time';
        input.className = 'form-input notification-time-input';
        input.value = time;
        input.dataset.index = String(index);
        input.dataset.notificationKey = settingKey;
        input.style.flex = '1';
        const remove = document.createElement('button');
        remove.type = 'button';
        remove.className = 'btn-secondary notification-remove-time';
        remove.dataset.index = String(index);
        remove.dataset.notificationKey = settingKey;
        remove.style.cssText = 'padding:6px 10px; font-size:0.76rem;';
        remove.textContent = '移除';
        row.append(input, remove);
        container.appendChild(row);
      });
      container.querySelectorAll('.notification-time-input').forEach(input => {
        input.addEventListener('change', () => {
          const index = Number(input.dataset.index);
          const key = input.dataset.notificationKey;
          if (key && /^([01]\d|2[0-3]):[0-5]\d$/.test(input.value)) settings[key][index] = input.value;
        });
      });
      container.querySelectorAll('.notification-remove-time').forEach(button => {
        button.addEventListener('click', () => {
          const key = button.dataset.notificationKey;
          if (!key || !Array.isArray(settings[key])) return;
          settings[key].splice(Number(button.dataset.index), 1);
          renderNotificationTimeGroup(key, containerId);
        });
      });
  }

  function renderNotificationTimes() {
    renderNotificationTimeGroup('notificationTimes', 'settingNotificationTimes');
    renderNotificationTimeGroup('routineNotificationTimes', 'settingRoutineNotificationTimes');
    renderNotificationTimeGroup('todayTaskNotificationTimes', 'settingTodayTaskNotificationTimes');
    renderNotificationTimeGroup('weekTaskNotificationTimes', 'settingWeekTaskNotificationTimes');
  }

  function loadUserState() {
    try {
      const saved = localStorage.getItem(STORAGE_KEY_USER_STATE);
      if (saved) {
        currentUserState = Object.assign({}, currentUserState, JSON.parse(saved));
      }
    } catch (e) {
      console.warn('載入使用者狀態失敗:', e);
    }
  }

  function saveUserState() {
    try {
      localStorage.setItem(STORAGE_KEY_USER_STATE, JSON.stringify(currentUserState));
    } catch (e) {
      console.error('儲存使用者狀態失敗:', e);
    }
  }

  function loadLastFocusState() {
    try {
      const saved = localStorage.getItem(STORAGE_KEY_LAST_FOCUS_STATE);
      lastFocusState = saved ? SyncEngine.sanitizeLastFocusState(JSON.parse(saved)) : null;
    } catch (e) {
      lastFocusState = null;
    }
  }

  function saveLastFocusState() {
    try {
      if (lastFocusState) {
        localStorage.setItem(STORAGE_KEY_LAST_FOCUS_STATE, JSON.stringify(lastFocusState));
      } else {
        localStorage.removeItem(STORAGE_KEY_LAST_FOCUS_STATE);
      }
    } catch (e) {
      console.warn('儲存接關狀態失敗:', e);
    }
  }

  function clearLastFocusState(taskId = null) {
    if (!lastFocusState || (taskId && lastFocusState.taskId !== taskId)) return;
    lastFocusState = null;
    saveLastFocusState();
  }

  function updateLastFocusState(item, note = '') {
    if (!item || item.done || item.bucket === 'release' || isRoutineStopped(item)) return;
    lastFocusState = {
      taskId: item.id,
      note: typeof note === 'string' ? note.trim().slice(0, 600) : '',
      endedAt: Date.now(),
      dismissedUntil: null
    };
    saveLastFocusState();
  }

  function getNextLocalDayStart() {
    const next = new Date();
    next.setHours(24, 0, 0, 0);
    return next.getTime();
  }

  function getResumableFocusTask() {
    if (!lastFocusState) return null;
    if (Date.now() - lastFocusState.endedAt > LAST_FOCUS_STATE_MAX_AGE_MS) {
      clearLastFocusState();
      return null;
    }
    const item = items.find(candidate => candidate.id === lastFocusState.taskId);
    if (!item || item.done || item.bucket === 'release' || isRoutineStopped(item)) {
      clearLastFocusState();
      return null;
    }
    if (lastFocusState.dismissedUntil && Date.now() < lastFocusState.dismissedUntil) return null;
    if (items.some(candidate => candidate.isNow && !candidate.done)) return null;
    return item;
  }

  function renderResumeTaskBar() {
    const bar = document.getElementById('resumeTaskBar');
    if (!bar) return;
    const item = getResumableFocusTask();
    if (!item) {
      bar.style.display = 'none';
      return;
    }
    const title = document.getElementById('resumeTaskTitle');
    const note = document.getElementById('resumeTaskNote');
    if (title) title.textContent = item.text;
    if (note) {
      note.textContent = lastFocusState.note || '';
      note.style.display = lastFocusState.note ? 'inline' : 'none';
    }
    bar.style.display = 'flex';
  }

  function getTodayDateStr(d = new Date()) {
    const pad = (n) => String(n).padStart(2, '0');
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  }

  function isRoutineStopped(item) {
    return SyncEngine.isRoutineStopped(item, getTodayDateStr());
  }

  function setRoutineEndDate(item, value) {
    const endDate = SyncEngine.isValidDateString(value) ? value : null;
    if ((item.routineEndDate || null) === endDate) return;
    item.routineEndDate = endDate;
    item.routineEndDateUpdatedAt = Date.now();
    item.updatedAt = item.routineEndDateUpdatedAt;
  }

  function getCompletedRootTasks() {
    return items.filter(item => item.done && !item.parentId && !item.isRoutine);
  }

  function getRoutineCompletionDatesForWeek(item, weekKey = getWeekKey(new Date())) {
    return SyncEngine.getRoutineWeekDates(item, weekKey);
  }

  function hasRoutineCompletionOnDate(item, dateStr) {
    return SyncEngine.sanitizeRoutineCompletions(item.routineCompletions)
      .some(entry => entry.date === dateStr);
  }

  function updateRoutineCompletion(item, isCompleted, dateStr = getTodayDateStr()) {
    const now = Date.now();
    let completions = SyncEngine.sanitizeRoutineCompletions(item.routineCompletions);
    if (isCompleted) {
      if (!completions.some(entry => entry.date === dateStr)) {
        completions.push({ date: dateStr, completedAt: now });
      }
    } else {
      completions = completions.filter(entry => entry.date !== dateStr);
    }
    item.routineCompletions = SyncEngine.sanitizeRoutineCompletions(completions);
    if (isCompleted) {
      item.isNow = false;
      clearLastFocusState(item.id);
    }

    if (item.routineCadence === 'weekly') {
      const currentWeekKey = getWeekKey(new Date(`${dateStr}T12:00:00`));
      item.weeklyCompletedDates = getRoutineCompletionDatesForWeek(item, currentWeekKey);
      item.lastResetWeek = currentWeekKey;
      item.done = item.weeklyCompletedDates.length >= (item.weeklyTarget || 2);
      item.doneAt = item.done ? now : null;
      return item.weeklyCompletedDates.length;
    }

    item.lastResetDate = dateStr;
    item.done = !!isCompleted;
    item.doneAt = isCompleted ? now : null;
    return isCompleted ? 1 : 0;
  }

  function checkAndResetRoutines() {
    const todayStr = getTodayDateStr();
    const currentWeekKey = getWeekKey(new Date());
    const res = SyncEngine.resetRoutinesPure(items, todayStr, currentWeekKey, Date.now());
    if (res.changed) {
      items = res.items;
      saveItems();
    }
  }

  let lastRoutineViewDate = getTodayDateStr();

  function refreshRoutineDay() {
    const today = getTodayDateStr();
    if (lastRoutineViewDate === today) return;
    lastRoutineViewDate = today;
    renderAll();
    const modal = document.getElementById('modalRoutines');
    if (modal && modal.style.display === 'flex') renderRoutinesModal();
    syncAndroidNotifications();
  }

  function scheduleRoutineDayRefresh() {
    setTimeout(() => {
      refreshRoutineDay();
      scheduleRoutineDayRefresh();
    }, getNextLocalDayStart() - Date.now() + 50);
  }

  function checkStartupStatePrompt() {
    const elapsed = Date.now() - (currentUserState.updatedAt || 0);
    // 若超過 3.5 小時未更新，或今日剛開工，提示速評當前能量
    if (elapsed > 3.5 * 60 * 60 * 1000) {
      setTimeout(() => {
        showPostTaskCheckin(null, true);
      }, 700);
    }
  }

  function showPostTaskCheckin(taskItem = null, isStartup = false) {
    const checkinEl = document.getElementById('postTaskCheckin');
    const titleEl = document.getElementById('postTaskCheckinTitle');
    if (!checkinEl) return;
    if (isStartup) {
      if (titleEl) titleEl.textContent = '歡迎上桌開工！目前身心能量狀態如何？';
    } else if (taskItem) {
      if (titleEl) titleEl.textContent = `剛完成「${taskItem.text}」！目前感覺如何？`;
    } else {
      if (titleEl) titleEl.textContent = '目前身心能量狀態感覺如何？';
    }
    checkinEl.style.display = 'block';
  }

  function closePostTaskCheckin() {
    const checkinEl = document.getElementById('postTaskCheckin');
    if (checkinEl) checkinEl.style.display = 'none';
  }

  function setUserState(energy, flow) {
    currentUserState.energy = energy;
    currentUserState.flow = flow;
    currentUserState.updatedAt = Date.now();
    saveUserState();
    ambientDismissed = false;
    ambientCurrentIndex = 0;
    closePostTaskCheckin();
    renderAmbientSuggestion();
    const stateLabels = {
      'high_smooth': '充沛 · 順暢',
      'high_stuck': '充沛 · 卡關',
      'low_smooth': '疲憊 · 順暢',
      'low_stuck': '疲憊 · 卡關'
    };
    const key = `${energy}_${flow}`;
    showToast(`狀態已更新為【${stateLabels[key] || ''}】，推薦條已同步調整`);
  }

  function loadSyncConfig() {
    try {
      const saved = localStorage.getItem(STORAGE_KEY_SYNC);
      if (saved) {
        syncConfig = Object.assign({}, syncConfig, JSON.parse(saved));
      }
    } catch (e) {
      console.warn('載入同步設定失敗:', e);
    }
  }

  function saveSyncConfig() {
    try {
      localStorage.setItem(STORAGE_KEY_SYNC, JSON.stringify(syncConfig));
    } catch (e) {
      console.error('儲存同步設定失敗:', e);
    }
  }

  // --- 任務大小與耗時預估 (試水溫 5-10m / 小 15-30m / 中 1-2h / 大 2h+) ---
  function guessSize(text, typeId) {
    if (!text) return 'micro';
    const lower = text.toLowerCase();

    // 大任務關鍵詞 (2h+ 深度專案、論文、重大工作)
    const largeKeywords = [
      '論文', '專案', '專題', '架構', '重構', '期末', '考科', '大掃除',
      '整天', '全天', '系統設計', '複習全部', '完整', '大批'
    ];
    for (const kw of largeKeywords) {
      if (lower.includes(kw)) return 'large';
    }
    if (typeId === 'bulk_organize') return 'large';

    // 中任務關鍵詞 (1-2h 專注時段)
    const mediumKeywords = [
      '寫程式', '研究', '組裝', '測試', '實驗', '修繕', '製作', '重訓',
      '運動', '跑步', '閱讀', '章節', '練習', 'code', 'coding', '報告', '讀書'
    ];
    for (const kw of mediumKeywords) {
      if (lower.includes(kw)) return 'medium';
    }
    if (typeId === 'deep_focus' || typeId === 'hands_on' || typeId === 'physical') {
      return 'medium';
    }

    // 常規小任務關鍵詞 (15-30m 具體行政瑣事、回信、繳費、打電話、採買)
    const smallKeywords = [
      '回信', '郵件', '繳費', '打電話', '聯絡', '通知', '採買', '買', '匯款', '填表', '預約', '洗衣服', '丟垃圾'
    ];
    for (const kw of smallKeywords) {
      if (lower.includes(kw)) return 'small';
    }
    if (typeId === 'admin' || typeId === 'errand') {
      return 'small';
    }

    // 若無法明確估算或內容模糊：自動設為「試水溫 5-10m」，零壓力破除起步阻力
    return 'micro';
  }

  // 切換「今日」與「本週」工作桌
  function switchWorkbench(target) {
    activeWorkbench = target === 'week' ? 'week' : 'today';
    const tabToday = document.getElementById('tabWorkbenchToday');
    const tabWeek = document.getElementById('tabWorkbenchWeek');
    const secToday = document.getElementById('sectionToday');
    const secWeek = document.getElementById('sectionWeek');

    if (activeWorkbench === 'today') {
      if (tabToday) {
        tabToday.classList.add('active');
        tabToday.setAttribute('aria-selected', 'true');
      }
      if (tabWeek) {
        tabWeek.classList.remove('active');
        tabWeek.setAttribute('aria-selected', 'false');
      }
      if (secToday) secToday.style.display = 'block';
      if (secWeek) secWeek.style.display = 'none';
    } else {
      if (tabToday) {
        tabToday.classList.remove('active');
        tabToday.setAttribute('aria-selected', 'false');
      }
      if (tabWeek) {
        tabWeek.classList.add('active');
        tabWeek.setAttribute('aria-selected', 'true');
      }
      if (secToday) secToday.style.display = 'none';
      if (secWeek) secWeek.style.display = 'block';
    }
  }

  function loadItems() {
    try {
      const saved = localStorage.getItem(STORAGE_KEY_ITEMS);
      if (saved) {
        const parsed = JSON.parse(saved);
        items = SyncEngine.sanitizeItems(parsed);
        // 補齊可能缺失的動態屬性
        items.forEach(it => {
          if (!it.size) {
            it.size = guessSize(it.text, it.typeId);
          }
          if (!it.quadrant) {
            it.quadrant = getComputedQuadrant(it);
          }
        });
      }
      const savedTombstones = localStorage.getItem(STORAGE_KEY_TOMBSTONES);
      if (savedTombstones) {
        tombstones = SyncEngine.sanitizeTombstones(JSON.parse(savedTombstones));
      }
    } catch (e) {
      console.warn('載入任務失敗:', e);
      items = [];
      tombstones = {};
    }
  }

  function saveItems() {
    try {
      SyncEngine.normalizeTaskRelations(items);
      localStorage.setItem(STORAGE_KEY_ITEMS, JSON.stringify(items));
      localStorage.setItem(STORAGE_KEY_TOMBSTONES, JSON.stringify(tombstones));
      syncAndroidNotifications();
    } catch (e) {
      console.error('儲存任務失敗:', e);
    }
  }

  function loadProjects() {
      try {
        const saved = localStorage.getItem(STORAGE_KEY_PROJECTS);
        projects = saved ? SyncEngine.sanitizeProjects(JSON.parse(saved)) : [];
      } catch (e) {
        console.warn('載入專案失敗:', e);
        projects = [];
      }
  }

  function saveProjects() {
      try {
        localStorage.setItem(STORAGE_KEY_PROJECTS, JSON.stringify(projects));
      } catch (e) {
        console.error('儲存專案失敗:', e);
      }
  }

  function getProjectItems(projectId) {
        return items.filter(item => !item.isRoutine && item.projectId === projectId);
  }

  function formatProjectMinutes(minutes) {
        const rounded = Math.round(minutes || 0);
        if (rounded < 60) return `${rounded} 分鐘`;
        const hours = Math.floor(rounded / 60);
        const rest = rounded % 60;
        return rest ? `${hours} 小時 ${rest} 分鐘` : `${hours} 小時`;
  }

  function getProjectById(projectId) {
        return projects.find(project => project.id === projectId) || null;
  }

  function getProjectStatsRange() {
        const startInput = document.getElementById('projectStatsStart');
        const endInput = document.getElementById('projectStatsEnd');
        return {
          startDate: startInput && startInput.value ? startInput.value : null,
          endDate: endInput && endInput.value ? endInput.value : null
        };
  }

  function renderProjects() {
    const list = document.getElementById('projectList');
    if (!list) return;
    list.innerHTML = '';
    const activeProjects = projects.filter(project => !project.archived);
    const archivedProjects = projects.filter(project => project.archived);
    if (!activeProjects.length) {
      const empty = document.createElement('div');
      empty.className = 'project-empty';
      empty.textContent = archivedProjects.length ? '目前沒有進行中的專案。' : '還沒有學期專案。';
      list.appendChild(empty);
    }
    const appendEntries = (entries, archived = false) => entries.forEach(project => {
      const entry = document.createElement('button');
      entry.type = 'button';
      entry.className = `project-list-entry${archived ? ' is-archived' : ''}`;
      entry.textContent = archived ? `${project.name} · 已封存` : project.name;
      entry.addEventListener('click', () => openProjectForm(project));
      list.appendChild(entry);
    });
    appendEntries(activeProjects);

    if (archivedProjects.length) {
      const archivedToggle = document.createElement('button');
      archivedToggle.type = 'button';
      archivedToggle.className = 'project-archive-toggle';
      archivedToggle.textContent = showArchivedProjects
        ? `收合已封存專案 (${archivedProjects.length})`
        : `查看已封存專案 (${archivedProjects.length})`;
      archivedToggle.addEventListener('click', () => {
        showArchivedProjects = !showArchivedProjects;
        renderProjects();
      });
      list.appendChild(archivedToggle);
      if (showArchivedProjects) appendEntries(archivedProjects, true);
    }
  }

  function appendProjectMarkdownInline(container, text) {
    const tokenPattern = /(\*\*[^*]+\*\*|`[^`]+`|\[[^\]]+\]\([^\s)]+\))/g;
    let lastIndex = 0;
    String(text).split(tokenPattern).forEach(part => {
      if (!part) return;
      if (part.startsWith('**') && part.endsWith('**')) {
        const strong = document.createElement('strong');
        strong.textContent = part.slice(2, -2);
        container.appendChild(strong);
      } else if (part.startsWith('`') && part.endsWith('`')) {
        const code = document.createElement('code');
        code.textContent = part.slice(1, -1);
        container.appendChild(code);
      } else {
        const link = part.match(/^\[([^\]]+)\]\(([^\s)]+)\)$/);
        if (link && /^https?:\/\//i.test(link[2])) {
          const anchor = document.createElement('a');
          anchor.href = link[2];
          anchor.target = '_blank';
          anchor.rel = 'noopener';
          anchor.textContent = link[1];
          container.appendChild(anchor);
        } else {
          container.appendChild(document.createTextNode(part));
        }
      }
      lastIndex += part.length;
    });
  }

  function renderProjectMarkdown(container, markdown) {
    if (!container) return;
    container.innerHTML = '';
    const lines = String(markdown || '').split(/\r?\n/);
    let list = null;
    lines.forEach(line => {
      const heading = line.match(/^(#{1,3})\s+(.+)$/);
      const bullet = line.match(/^\s*[-*+]\s+(.+)$/);
      if (heading) {
        list = null;
        const element = document.createElement(`h${heading[1].length + 3}`);
        appendProjectMarkdownInline(element, heading[2]);
        container.appendChild(element);
      } else if (bullet) {
        if (!list) {
          list = document.createElement('ul');
          container.appendChild(list);
        }
        const item = document.createElement('li');
        appendProjectMarkdownInline(item, bullet[1]);
        list.appendChild(item);
      } else if (line.trim()) {
        list = null;
        const paragraph = document.createElement('p');
        appendProjectMarkdownInline(paragraph, line);
        container.appendChild(paragraph);
      }
    });
  }

  function sendMilestoneToInbox(project, milestone) {
    const existing = milestone.inboxItemId && items.find(item => item.id === milestone.inboxItemId);
    if (existing) {
      existing.bucket = 'inbox';
      existing.deadline = milestone.deadline || project.deadline || existing.deadline;
      existing.updatedAt = Date.now();
      saveItems();
      showToast('已移到收集箱');
      return;
    }
    const now = Date.now();
    const typeId = guessTypeByKeywords(milestone.title);
    const item = {
      id: generateId(), text: milestone.title, notes: '', bucket: 'inbox', size: guessSize(milestone.title, typeId),
      done: false, doneAt: null, createdAt: now, updatedAt: now, deadline: milestone.deadline || project.deadline || null,
      isNow: false, isRoutine: false, routineTrigger: null, routineCadence: null, lastResetDate: null,
      parentId: null, projectId: project.id, typeId, typeSource: typeId ? 'rule' : 'ai', aiGenerated: false,
      manualQuadrant: null, quadrant: getComputedQuadrant({ text: milestone.title, deadline: milestone.deadline || project.deadline || null })
    };
    items.push(item);
    milestone.inboxItemId = item.id;
    project.updatedAt = now;
    saveItems();
    saveProjects();
    showToast('里程碑已加入收集箱');
  }

  function renderProjectDetails(project) {
    const details = document.getElementById('projectDetailContent');
    if (!details) return;
    details.innerHTML = '';
    if (!project) return;
    const range = getProjectStatsRange();
    const projectItems = getProjectItems(project.id);
    const progress = SyncEngine.getProjectProgress(project, projectItems);
    const stats = SyncEngine.getProjectTimeStats(project.id, getFocusSessions(), items, range.startDate, range.endDate);
    const summary = document.createElement('div');
    summary.className = 'project-detail-summary';
    summary.textContent = `${progress.done}/${progress.total} 個里程碑 · 已投入 ${formatProjectMinutes(stats.totalMinutes)}`;
    details.appendChild(summary);

    const overview = document.createElement('div');
    overview.className = 'project-overview';
    const addEditableBlock = (label, value, section, renderValue) => {
      const block = document.createElement('div');
      block.className = 'project-info-block';
      block.title = `編輯${label}`;
      block.tabIndex = 0;
      block.setAttribute('role', 'button');
      const labelEl = document.createElement('span');
      labelEl.className = 'project-info-label';
      labelEl.textContent = label;
      const valueEl = document.createElement('div');
      valueEl.className = 'project-info-value';
      if (renderValue) renderValue(valueEl, value);
      else valueEl.textContent = value || '尚未設定';
      block.append(labelEl, valueEl);
      block.addEventListener('click', () => setProjectEditSection(section));
      block.addEventListener('keydown', event => {
        if (event.key === 'Enter' || event.key === ' ') {
          event.preventDefault();
          setProjectEditSection(section);
        }
      });
      overview.appendChild(block);
    };
    addEditableBlock('名稱', project.name, 'name');
    addEditableBlock('說明', project.description, 'description', (container, markdown) => {
      container.classList.add('project-markdown');
      if (markdown) renderProjectMarkdown(container, markdown);
      else container.textContent = '尚未設定';
      container.querySelectorAll('a').forEach(link => link.addEventListener('click', event => event.stopPropagation()));
    });
    addEditableBlock('日期', `${project.startDate || '未設定'} 至 ${project.deadline || '未設定'}`, 'dates');
    details.appendChild(overview);

    const milestoneList = document.createElement('div');
    milestoneList.className = 'project-detail-list';
    milestoneList.dataset.projectEditSection = 'milestones';
    milestoneList.title = '編輯里程碑';
    milestoneList.addEventListener('dblclick', () => setProjectEditSection('milestones'));
    const milestoneHeading = document.createElement('button');
    milestoneHeading.type = 'button';
    milestoneHeading.className = 'project-section-heading';
    milestoneHeading.textContent = '里程碑';
    milestoneHeading.addEventListener('click', () => setProjectEditSection('milestones'));
    milestoneList.appendChild(milestoneHeading);
    project.milestones.sort((a, b) => a.order - b.order).forEach(milestone => {
      const row = document.createElement('div');
      row.className = 'project-detail-row';
      const check = document.createElement('input');
      check.type = 'checkbox';
      check.checked = milestone.done;
      check.addEventListener('change', () => {
        milestone.done = check.checked;
        project.updatedAt = Date.now();
        saveProjects();
        renderProjectDetails(project);
      });
      const text = document.createElement('span');
      text.className = 'project-detail-row-text';
      text.textContent = milestone.deadline ? `${milestone.title} · ${milestone.deadline}` : milestone.title;
      const inbox = document.createElement('button');
      inbox.type = 'button';
      inbox.className = 'btn-secondary';
      inbox.textContent = milestone.inboxItemId ? '移至收集箱' : '加入收集箱';
      inbox.addEventListener('click', () => {
        sendMilestoneToInbox(project, milestone);
        renderProjectDetails(project);
      });
      const remove = document.createElement('button');
      remove.type = 'button';
      remove.className = 'btn-secondary project-row-remove';
      remove.textContent = '刪除';
      remove.addEventListener('click', () => {
        if (!confirm(`確定刪除里程碑「${milestone.title}」？${milestone.inboxItemId ? '\n\n已加入收集箱的任務會保留。' : ''}`)) return;
        project.milestones = project.milestones.filter(candidate => candidate.id !== milestone.id);
        project.updatedAt = Date.now();
        saveProjects();
        renderProjectDetails(project);
        showToast('里程碑已刪除');
      });
      row.append(check, text, inbox, remove);
      milestoneList.appendChild(row);
    });
    details.appendChild(milestoneList);

    const taskSection = document.createElement('div');
    taskSection.className = 'project-task-section';
    const taskTitle = document.createElement('div');
    taskTitle.className = 'form-label';
    taskTitle.textContent = '專案任務';
    taskSection.appendChild(taskTitle);
    const createProjectTaskRow = (item, isChild = false, showText = true) => {
      const row = document.createElement('div');
      row.className = `project-detail-row project-task-row${item.done ? ' is-complete' : ' is-active'}${isChild ? ' is-child' : ''}${showText ? '' : ' is-actions-only'}`;
      if (showText) {
        const text = document.createElement('span');
        text.className = 'project-detail-row-text';
        text.textContent = isChild ? item.text : item.text;
        row.appendChild(text);
        const status = document.createElement('span');
        status.className = 'project-task-status';
        status.textContent = item.done ? '已完成' : '進行中';
        row.appendChild(status);
      }
      const inbox = document.createElement('button');
      inbox.type = 'button';
      inbox.className = 'btn-secondary';
      inbox.textContent = '移至收集箱';
      inbox.addEventListener('click', () => {
        item.bucket = 'inbox';
        item.deadline = item.deadline || project.deadline || null;
        item.updatedAt = Date.now();
        saveItems();
        renderProjectDetails(project);
        showToast('任務已移至收集箱');
      });
      const remove = document.createElement('button');
      remove.type = 'button';
      remove.className = 'btn-secondary project-row-remove';
      remove.textContent = '移出專案';
      remove.title = '解除專案關聯，不會刪除原任務';
      remove.addEventListener('click', () => {
        item.projectId = null;
        item.updatedAt = Date.now();
        if (!isChild) {
          items.filter(child => child.parentId === item.id && child.projectId === project.id).forEach(child => {
            child.projectId = null;
            child.updatedAt = Date.now();
          });
        }
        saveItems();
        renderProjectDetails(project);
        showToast('任務已移出專案');
      });
      row.append(inbox, remove);
      return row;
    };
    const projectRoots = projectItems.filter(item => !item.parentId);
    const projectRootIds = new Set(projectRoots.map(item => item.id));
    const appendTaskGroup = (parent, container, childItems = null, parentIsProjectItem = true) => {
      // 主任務已屬於專案時，回溯所有既有子任務。這讓舊資料中尚未寫入
      // child.projectId 的子任務仍可在專案內折疊查看。
      const children = (childItems || items
        .filter(item => !item.isRoutine && item.parentId === parent.id))
        .sort((a, b) => Number(a.done) - Number(b.done));
      if (!children.length) {
        container.appendChild(createProjectTaskRow(parent));
        return;
      }
      const disclosure = document.createElement('details');
      disclosure.className = `project-task-group${parent.done ? ' is-complete' : ' is-active'}`;
      const summary = document.createElement('summary');
      const title = document.createElement('span');
      title.className = 'project-task-group-title';
      title.textContent = parent.text;
      const meta = document.createElement('span');
      meta.className = 'project-task-group-meta';
      meta.textContent = `${children.length} 個子任務`;
      summary.append(title, meta);
      disclosure.appendChild(summary);
      // 相容舊資料：專案曾可單獨加入子任務，這時主任務可能尚未帶有 projectId。
      // 仍以它作為群組標題，但不顯示不屬於此專案的主任務操作。
      if (parentIsProjectItem) disclosure.appendChild(createProjectTaskRow(parent, false, false));
      children.forEach(child => disclosure.appendChild(createProjectTaskRow(child, true)));
      container.appendChild(disclosure);
    };
    const appendTaskState = (done, label) => {
      const roots = projectRoots.filter(item => item.done === done);
      const orphanGroups = new Map();
      projectItems
        .filter(item => item.parentId && !projectRootIds.has(item.parentId) && item.done === done)
        .forEach(item => {
          const parent = getParentItem(item);
          const key = parent ? `parent:${parent.id}` : `item:${item.id}`;
          if (!orphanGroups.has(key)) orphanGroups.set(key, { parent, children: [] });
          orphanGroups.get(key).children.push(item);
        });
      if (!roots.length && !orphanGroups.size) return;
      const stateGroup = document.createElement('details');
      stateGroup.className = `project-task-state${done ? ' is-complete' : ' is-active'}`;
      stateGroup.open = !done;
      const summary = document.createElement('summary');
      const stateLabel = document.createElement('span');
      stateLabel.textContent = label;
      const count = document.createElement('span');
      count.className = 'project-task-state-count';
      count.textContent = `${roots.length + orphanGroups.size} 個主任務`;
      summary.append(stateLabel, count);
      stateGroup.appendChild(summary);
      roots.forEach(item => appendTaskGroup(item, stateGroup));
      orphanGroups.forEach(group => {
        if (group.parent && group.children.length) {
          appendTaskGroup(group.parent, stateGroup, group.children, false);
        } else {
          stateGroup.appendChild(createProjectTaskRow(group.children[0], true));
        }
      });
      taskSection.appendChild(stateGroup);
    };
    appendTaskState(false, '進行中');
    appendTaskState(true, '已完成');
    const picker = document.createElement('select');
    picker.className = 'form-select';
    const placeholder = document.createElement('option');
    placeholder.value = '';
    placeholder.textContent = '加入既有任務或已完成紀錄…';
    picker.appendChild(placeholder);
    const addPickerGroup = (label, candidates) => {
      if (!candidates.length) return;
      const group = document.createElement('optgroup');
      group.label = label;
      candidates.forEach(item => {
        const option = document.createElement('option');
        option.value = item.id;
        const childCount = items.filter(child => child.parentId === item.id && !child.isRoutine).length;
        const childLabel = childCount ? ` · ${childCount} 個子任務` : '';
        option.textContent = item.done
          ? `${item.text}${childLabel} · ${new Date(item.doneAt || item.updatedAt || Date.now()).toLocaleDateString('zh-TW')} 完成`
          : `${item.text}${childLabel}`;
        group.appendChild(option);
      });
      picker.appendChild(group);
    };
    // 未加入專案時只讓使用者挑選主任務；選定後會連同既有子任務一起關聯，
    // 專案內再以階層方式查看，避免選單被小任務淹沒。
    const availableItems = items.filter(item => !item.isRoutine && !item.parentId && !item.projectId);
    addPickerGroup('未完成任務', availableItems.filter(item => !item.done));
    addPickerGroup('已完成紀錄', availableItems.filter(item => item.done)
      .sort((a, b) => (b.doneAt || b.updatedAt || 0) - (a.doneAt || a.updatedAt || 0)));
    const add = document.createElement('button');
    add.type = 'button';
    add.className = 'btn-secondary';
    add.textContent = '加入專案';
    add.addEventListener('click', () => {
      const item = items.find(candidate => candidate.id === picker.value);
      if (!item || item.isRoutine) return;
      item.projectId = project.id;
      if (!item.done) item.deadline = item.deadline || project.deadline || null;
      item.updatedAt = Date.now();
      items.filter(child => child.parentId === item.id && !child.isRoutine).forEach(child => {
        child.projectId = project.id;
        child.updatedAt = Date.now();
      });
      saveItems();
      renderProjectDetails(project);
      showToast(item.done ? '已完成紀錄已加入專案' : '任務已加入專案');
    });
    const assign = document.createElement('div');
    assign.className = 'project-detail-actions';
    assign.append(picker, add);
    taskSection.appendChild(assign);
    details.appendChild(taskSection);

    const actions = document.createElement('div');
    actions.className = 'project-detail-actions';
    const archive = document.createElement('button');
    archive.type = 'button';
    archive.className = 'btn-secondary';
    archive.textContent = project.archived ? '取消封存' : '封存專案';
    archive.addEventListener('click', () => {
      project.archived = !project.archived;
      project.updatedAt = Date.now();
      saveProjects();
      closeProjectForm();
      if (project.archived) showArchivedProjects = true;
      renderProjects();
      showToast(project.archived ? '專案已封存，可在已封存專案查看' : '專案已取消封存');
    });
    const remove = document.createElement('button');
    remove.type = 'button';
    remove.className = 'btn-secondary project-delete-button';
    remove.textContent = '刪除專案';
    remove.addEventListener('click', () => {
      const relatedCount = items.filter(item => item.projectId === project.id).length;
      const message = relatedCount
        ? `確定刪除「${project.name}」？\n\n${relatedCount} 件關聯任務會保留並解除專案關聯，收集箱內容不會被刪除。`
        : `確定刪除「${project.name}」？此動作無法復原。`;
      if (!confirm(message)) return;
      items.forEach(item => {
        if (item.projectId === project.id) {
          item.projectId = null;
          item.updatedAt = Date.now();
        }
      });
      projects = projects.filter(candidate => candidate.id !== project.id);
      saveItems();
      saveProjects();
      closeProjectForm();
      renderProjects();
      showToast('專案已刪除，關聯任務已保留');
    });
    actions.append(archive, remove);
    details.appendChild(actions);
  }

  function setProjectEditSection(section = null) {
    const form = document.getElementById('projectForm');
    const details = document.getElementById('projectDetailContent');
    if (!form || !details) return;
    form.dataset.editSection = section || '';
    form.style.display = section ? 'grid' : 'none';
    details.style.display = section ? 'none' : '';
    form.querySelectorAll('[data-project-edit-section]').forEach(element => {
      element.style.display = element.dataset.projectEditSection === section ? 'block' : 'none';
    });
    if (section) {
      const input = form.querySelector(`[data-project-edit-section="${section}"] input, [data-project-edit-section="${section}"] textarea`);
      if (input) input.focus();
    }
  }

  function openProjectForm(project = null) {
    const modal = document.getElementById('modalProjectEditor');
    const form = document.getElementById('projectForm');
    if (!modal || !form) return;
    document.getElementById('projectEditorTitle').textContent = project ? project.name : '新增專案';
    document.getElementById('projectEditingId').value = project ? project.id : '';
    document.getElementById('projectName').value = project ? project.name : '';
    document.getElementById('projectDescription').value = project ? project.description : '';
    document.getElementById('projectStartDate').value = project && project.startDate ? project.startDate : '';
    document.getElementById('projectDeadline').value = project && project.deadline ? project.deadline : '';
    document.getElementById('projectMilestones').value = project
      ? project.milestones.sort((a, b) => a.order - b.order).map(m => `${m.title}${m.deadline ? ` | ${m.deadline}` : ''}`).join('\n')
      : '';
    renderProjectDetails(project);
    modal.style.display = 'flex';
    setProjectEditSection(project ? null : 'name');
  }

  function closeProjectForm() {
    const modal = document.getElementById('modalProjectEditor');
    if (modal) modal.style.display = 'none';
  }

  function openProjectsModal() {
        const modal = document.getElementById('modalProjects');
        if (!modal) return;
        closeProjectForm();
        renderProjects();
        modal.style.display = 'flex';
  }

  async function loadRules() {
    try {
      const res = await fetch('./rules.json');
      if (res.ok) {
        const data = await res.json();
        if (data && data.taskTypes) {
          rules = data;
        }
      }
    } catch (e) {
      console.info('使用內建預設規則對照表:', e);
    }
  }

  // --- 主題切換 ---
  function applyTheme(theme) {
    if (theme === 'dark') {
      document.documentElement.setAttribute('data-theme', 'dark');
    } else if (theme === 'light') {
      document.documentElement.setAttribute('data-theme', 'light');
    } else {
      document.documentElement.removeAttribute('data-theme');
    }
  }

  function applyExperienceMode() {
    if (typeof document === 'undefined' || !document.body) return;
    if (settings.simpleMode && activeWorkbench === 'week') {
      activeWorkbench = 'today';
    }
    document.body.classList.toggle('simple-mode', !!settings.simpleMode);
  }

  function isAndroidAppRuntime() {
    if (typeof window === 'undefined') return false;
    if (window.AndroidWidgetBridge) return true;
    return !!(window.Capacitor
      && typeof window.Capacitor.getPlatform === 'function'
      && window.Capacitor.getPlatform() === 'android');
  }

  function applyPlatformVisibility() {
    if (typeof document === 'undefined' || !document.body) return;
    const isAndroidApp = isAndroidAppRuntime();
    document.body.classList.toggle('is-android-app', isAndroidApp);
    document.body.classList.toggle('is-web-browser', !isAndroidApp);
    document.querySelectorAll('.android-app-only').forEach(el => {
      el.style.display = isAndroidApp ? '' : 'none';
    });
    document.querySelectorAll('.web-only').forEach(el => {
      el.style.display = isAndroidApp ? 'none' : '';
    });
    document.querySelectorAll('.desktop-web-only').forEach(el => {
      el.style.display = isAndroidApp ? 'none' : '';
    });
  }

  // 手機頂部避讓前鏡頭挖孔
  function applySafeTop(val) {
    const top = parseInt(val, 10) || 56;
    document.documentElement.style.setProperty('--app-safe-top', `${top}px`);
  }

  // --- 存取密碼鎖 (PIN Lock) ---
  let isLocked = false;

  async function hashPin(pin) {
    if (!pin) return '';
    const encoder = new TextEncoder();
    const data = encoder.encode(pin + '_taskdesk_salt');
    const hashBuffer = await crypto.subtle.digest('SHA-256', data);
    const hashArray = Array.from(new Uint8Array(hashBuffer));
    return hashArray.map(b => b.toString(16).padStart(2, '0')).join('');
  }

  function checkLockOnStartup() {
    const btnLock = document.getElementById('btnLockApp');
    const menuItemLock = document.getElementById('menuItemLock');
    if (settings.pinLock && settings.pinHash) {
      if (btnLock) btnLock.style.display = 'flex';
      if (menuItemLock) menuItemLock.style.display = 'flex';
      lockApp();
    } else {
      if (btnLock) btnLock.style.display = 'none';
      if (menuItemLock) menuItemLock.style.display = 'none';
    }
  }

  function lockApp() {
    isLocked = true;
    const overlay = document.getElementById('lockScreenOverlay');
    const input = document.getElementById('inputUnlockPin');
    if (overlay) {
      overlay.style.display = 'flex';
      if (input) {
        input.value = '';
        setTimeout(() => input.focus(), 80);
      }
    }
  }

  async function unlockApp() {
    const input = document.getElementById('inputUnlockPin');
    const overlay = document.getElementById('lockScreenOverlay');
    const card = overlay.querySelector('.lock-screen-card');
    const entered = input.value;
    const enteredHash = await hashPin(entered);

    if (enteredHash === settings.pinHash) {
      isLocked = false;
      overlay.style.display = 'none';
      input.value = '';
      showToast('工作桌已解鎖');
    } else {
      if (card) {
        card.classList.remove('lock-shake');
        void card.offsetWidth;
        card.classList.add('lock-shake');
      }
      showToast('密碼錯誤，請重新輸入');
      input.value = '';
      input.focus();
    }
  }

  // --- PWA 註冊 ---
  function setupPWA() {
    if ('serviceWorker' in navigator) {
      window.addEventListener('load', () => {
        navigator.serviceWorker.register('./sw.js').catch((err) => {
          console.info('ServiceWorker 註冊通知:', err);
        });
      });
    }
  }

  // --- 輔助工具函式 ---
  function generateId() {
    return 't_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 7);
  }

  function showToast(message, duration = 3000) {
    const container = document.getElementById('toastContainer');
    if (!container) return;
    const toast = document.createElement('div');
    toast.className = 'toast';
    toast.textContent = message;
    container.appendChild(toast);
    setTimeout(() => {
      toast.style.opacity = '0';
      toast.style.transition = 'opacity 0.25s ease-out';
      setTimeout(() => toast.remove(), 250);
    }, duration);
  }

  function getTypeById(typeId) {
    if (!typeId) return null;
    return rules.taskTypes.find(t => t.id === typeId) || null;
  }

  // 本機關鍵字猜測備案
  function guessTypeByKeywords(text) {
    if (!text) return null;
    const lower = text.toLowerCase();
    for (const type of rules.taskTypes) {
      if (type.keywords && Array.isArray(type.keywords)) {
        for (const kw of type.keywords) {
          if (lower.includes(kw.toLowerCase())) {
            return type.id;
          }
        }
      }
    }
    return null;
  }

  // 取得母任務對應的所有子任務
  function getSubtasks(parentId) {
    return items.filter(it => it.parentId === parentId);
  }

  function getParentItem(item) {
    return item && item.parentId ? items.find(it => it.id === item.parentId) || null : null;
  }

  function reconcileParentCompletion(parent) {
    if (!parent) return;
    const children = getSubtasks(parent.id);
    if (children.length === 0) return;
    const allDone = children.every(child => child.done);
    if (allDone && !parent.done) {
      parent.done = true;
      parent.doneAt = Date.now();
      parent.isNow = false;
      parent.updatedAt = Date.now();
    } else if (!allDone && parent.done) {
      parent.done = false;
      parent.doneAt = null;
      parent.updatedAt = Date.now();
    }
  }

  function getRecommendationTag(item) {
    return item && item.parentId ? '子任務 · 可獨立推薦' : null;
  }

  function getRecommendationDisplayText(item) {
    const parent = getParentItem(item);
    return parent ? `${parent.text} › ${item.text}` : item.text;
  }

  // 取得本週已完成頂層任務數量
  function getWeekCompletedCount() {
    const now = new Date();
    const currentWeekKey = getWeekKey(now);
    return getCompletedRootTasks().filter(it => it.doneAt && getWeekKey(new Date(it.doneAt)) === currentWeekKey).length;
  }

  function getWeekKey(date) {
    return SyncEngine.getIsoWeekKey(date);
  }

  function getWeekDateRangeStr(weekKey) {
    const [yearStr, weekStr] = weekKey.split('-W');
    const year = parseInt(yearStr, 10);
    const week = parseInt(weekStr, 10);
    // 計算該週週一
    const simple = new Date(year, 0, 1 + (week - 1) * 7);
    const dow = simple.getDay();
    const ISOweekStart = simple;
    if (dow <= 4) {
      ISOweekStart.setDate(simple.getDate() - simple.getDay() + 1);
    } else {
      ISOweekStart.setDate(simple.getDate() + 8 - simple.getDay());
    }
    const ISOweekEnd = new Date(ISOweekStart);
    ISOweekEnd.setDate(ISOweekStart.getDate() + 6);

    const f = (d) => `${d.getFullYear()}/${String(d.getMonth() + 1).padStart(2, '0')}/${String(d.getDate()).padStart(2, '0')}`;
    return `${f(ISOweekStart)} - ${f(ISOweekEnd)}`;
  }

  // --- 批次輸入解析 (支援換行純文字、縮排子任務、符號分割、及 Google Tasks Takeout JSON) ---
  function parseBatchInput(rawText, onlyUncompleted = true) {
    if (!rawText || !rawText.trim()) return [];
    const trimmed = rawText.trim();

    // 嘗試解析 JSON (例如 Google Tasks Takeout 或陣列)
    if (trimmed.startsWith('{') || trimmed.startsWith('[')) {
      try {
        const parsed = JSON.parse(trimmed);
        const tasksFound = [];

        function processTaskObject(task, isSub = false) {
          if (!task) return;
          if (onlyUncompleted && (task.status === 'completed' || task.done === true)) {
            return;
          }
          const title = task.title || task.text || task.name || task.summary || '';
          if (typeof title === 'string' && title.trim()) {
            let fullText = title.trim();
            if (task.notes && typeof task.notes === 'string' && task.notes.trim()) {
              fullText += ` (${task.notes.trim()})`;
            }
            tasksFound.push({ text: fullText, isSubtask: isSub });
          }
          if (Array.isArray(task.items) || Array.isArray(task.subtasks)) {
            const subItems = task.items || task.subtasks;
            subItems.forEach(st => processTaskObject(st, true));
          }
        }

        if (Array.isArray(parsed)) {
          parsed.forEach(it => {
            if (typeof it === 'string' && it.trim()) {
              tasksFound.push({ text: it.trim(), isSubtask: false });
            } else if (typeof it === 'object') {
              processTaskObject(it, !!(it.parent || it.parentId));
            }
          });
        } else if (typeof parsed === 'object') {
          // Google Takeout tasks#taskLists 格式
          if (Array.isArray(parsed.items)) {
            parsed.items.forEach(item => {
              if (Array.isArray(item.items)) {
                item.items.forEach(t => processTaskObject(t, !!(t.parent || t.parentId)));
              } else {
                processTaskObject(item, !!(item.parent || item.parentId));
              }
            });
          }
        }

        if (tasksFound.length > 0) {
          return tasksFound;
        }
      } catch (e) {
        // 非有效 JSON，繼續進行常規純文字拆解
      }
    }

    // 若包含換行符號：按行解析並識別縮排（Tab 或 2+ 空格）為子任務
    if (/[\r\n]/.test(rawText)) {
      const rawLines = rawText.split(/\r?\n/);
      const result = [];
      let hasPlainParent = false;
      for (const line of rawLines) {
        if (!line.trim()) continue;
        const indentMatch = line.match(/^([ \t]+)/);
        const isIndented = !!(indentMatch && (indentMatch[1].includes('\t') || indentMatch[1].length >= 2));
        const isMarkdownBullet = /^\s*[-*+]\s+/.test(line);
        let clean = line.trim();
        clean = clean.replace(/^[-*+•]\s+/, '').replace(/^\d+[\.、]\s*/, '').trim();
        if (clean.length > 0) {
          const isSubtask = isIndented || (isMarkdownBullet && hasPlainParent);
          result.push({ text: clean, isSubtask });
          if (!isSubtask && !isMarkdownBullet) {
            hasPlainParent = true;
          } else if (!isSubtask) {
            hasPlainParent = false;
          }
        }
      }
      return result;
    }

    // 若無換行符號：依頓號、逗號、分號分割為單層獨立任務
    const parts = rawText.split(/[、，,；;]+/);
    const result = [];
    for (let part of parts) {
      part = part.trim();
      part = part.replace(/^[-*•]\s+/, '').replace(/^\d+[\.、]\s*/, '').trim();
      if (part.length > 0) {
        result.push({ text: part, isSubtask: false });
      }
    }
    return result;
  }

  // --- 核心業務邏輯：新增項目 ---
  function addItemsToInbox(rawTexts, explicitSize, explicitQuadrant, explicitDeadline) {
    if (!rawTexts || rawTexts.length === 0) return [];

    const newItems = [];
    let currentParentItem = null;

    for (let rawElem of rawTexts) {
      let text = typeof rawElem === 'string' ? rawElem : (rawElem.text || '');
      const isSubtask = typeof rawElem === 'object' ? !!rawElem.isSubtask : false;
      if (!text || !text.trim()) continue;

      let parsedQuadrant = explicitQuadrant || null;
      let parsedDeadline = explicitDeadline || null;

      let isDone = false;
      if (/^\[[xX✓]\]\s*/.test(text) || /#done\b/i.test(text)) {
        isDone = true;
        text = text.replace(/^\[[xX✓]\]\s*/, '').replace(/#done\b/i, '').trim();
      }

      // 支援文字中解析標籤如 #q1, #q2, #q3, #q4
      const qMatch = text.match(/#(q[1-4])/i);
      if (qMatch) {
        parsedQuadrant = qMatch[1].toLowerCase();
        text = text.replace(qMatch[0], '').trim();
      }

      // 支援文字中解析死線如 #deadline:2026-10-15 或 #2026-10-15
      const dlMatch = text.match(/#deadline:(\d{4}-\d{2}-\d{2})/i) || text.match(/#(\d{4}-\d{2}-\d{2})/);
      if (dlMatch) {
        parsedDeadline = dlMatch[1];
        text = text.replace(dlMatch[0], '').trim();
      }

      let isRoutine = isCaptureRoutineActive;
      if (/#routine\b/i.test(text) || /#習慣(?=\s|$)/.test(text)) {
        isRoutine = true;
        text = text.replace(/#routine\b/i, '').replace(/#習慣(?=\s|$)/, '').trim();
      }
      if (!text.trim()) continue;

      // 判定是否作為子任務放入 currentParentItem
      const parentIdToUse = (isSubtask && currentParentItem && !currentParentItem.isRoutine && !isRoutine)
        ? currentParentItem.id : null;
      const targetBucket = isRoutine ? 'routine' : (parentIdToUse ? currentParentItem.bucket : 'inbox');

      // 立即使用本機關鍵字備案作為初值
      const keywordGuessedType = guessTypeByKeywords(text);
      const isAuto = (!explicitSize || explicitSize === 'auto');
      const itemSize = parentIdToUse ? 'micro' : (isAuto ? guessSize(text, keywordGuessedType) : explicitSize);
      const item = {
        id: generateId(),
        text: text,
        size: itemSize, // 'micro' | 'small' | 'medium' | 'large'
        bucket: targetBucket,
        isNow: false,
        done: isDone,
        doneAt: isDone ? Date.now() : null,
        createdAt: Date.now(),
        updatedAt: Date.now(),
        typeId: keywordGuessedType,
        typeSource: keywordGuessedType ? 'rule' : 'ai',
        parentId: parentIdToUse,
        aiGenerated: false,
        manualQuadrant: parsedQuadrant,
        quadrant: parsedQuadrant || getComputedQuadrant({ text: text, size: itemSize, deadline: parsedDeadline }),
        deadline: parsedDeadline || null,
        isRoutine: isRoutine,
        routineTrigger: isRoutine ? 'recharge' : null,
        routineCadence: isRoutine ? 'daily' : null,
        lastResetDate: isRoutine ? getTodayDateStr() : null
      };
      if (isRoutine && isDone) updateRoutineCompletion(item, true);
      items.push(item);
      newItems.push(item);

      if (!isSubtask || !currentParentItem) {
        currentParentItem = item;
      }
    }

    saveItems();
    renderAll();
    const projectModal = document.getElementById('modalProjects');
    if (projectModal && projectModal.style.display !== 'none') renderProjects();
    return newItems;
  }

  // 明確指定某項目為「現在做這個」（清除其他現在，並自動移入有效工作桌）
  function setAsNow(itemId) {
    const item = items.find(it => it.id === itemId);
    if (!item || item.done || isRoutineStopped(item)) return;

    items.forEach(it => {
      it.isNow = false;
    });
    item.isNow = true;
    item.updatedAt = Date.now();

    // 子任務沿用母任務工作桌；獨立推薦不會解除兩者的關聯。
    if (!item.isRoutine && item.bucket !== 'today' && item.bucket !== 'week') {
      const parent = getParentItem(item);
      item.bucket = parent && parent.bucket
        ? parent.bucket
        : (activeWorkbench === 'week' ? 'week' : 'today');
    }

    saveItems();
    renderAll();
  }

  // --- 分堆與狀態移動 ---
  function moveItemBucket(itemId, targetBucket) {
    const item = items.find(it => it.id === itemId);
    if (!item || item.isRoutine || !SyncEngine.ALLOWED_BUCKETS.has(targetBucket)) return;

    item.updatedAt = Date.now();
    const itemSize = item.size || guessSize(item.text, item.typeId);

    if (targetBucket === 'today') {
      // 檢查「今日」小任務與試水溫上限（母任務僅算一件頂層項目）
      if (itemSize === 'small' || itemSize === 'micro') {
        const currentTodaySmallCount = items.filter(it => 
          it.bucket === 'today' && !it.parentId && !it.done && 
          ['small', 'micro'].includes(it.size || guessSize(it.text, it.typeId))
        ).length;

        if (item.bucket !== 'today' && currentTodaySmallCount >= settings.todaySmallLimit) {
          showToast(`今日小任務/試水溫已滿 ${settings.todaySmallLimit} 件，要先移走一件或完成一件`);
          return;
        }
      }
    } else if (targetBucket === 'week') {
      // 檢查「這週」中與大任務上限
      if (itemSize === 'medium' || itemSize === 'large') {
        const currentWeekMedLargeCount = items.filter(it => 
          it.bucket === 'week' && !it.parentId && !it.done && 
          ['medium', 'large'].includes(it.size || guessSize(it.text, it.typeId))
        ).length;

        if (item.bucket !== 'week' && currentWeekMedLargeCount >= settings.weekMediumLargeLimit) {
          showToast(`這週中/大任務已滿 ${settings.weekMediumLargeLimit} 件，要先移走一件或完成一件`);
          return;
        }
      }
    } else {
      // 若移出「今日」與「這週」，取消其「現在」標記
      if (item.isNow) {
        item.isNow = false;
      }
    }

    item.bucket = targetBucket;

    // 連動子任務的 bucket
    const subtasks = getSubtasks(item.id);
    subtasks.forEach(sub => {
      sub.bucket = targetBucket;
      sub.updatedAt = Date.now();
    });

    saveItems();
    renderAll();
  }

  // 切換「現在做這個」（全域最多一個）
  function toggleItemNow(itemId) {
    const item = items.find(it => it.id === itemId);
    if (!item || isRoutineStopped(item)) return;

    if (item.isNow) {
      if (activeFocusTaskId === item.id) updateLastFocusState(item, kairosSession.pauseResumeNote);
      item.isNow = false;
    } else {
      // 先取消其他所有項目的 isNow
      items.forEach(it => {
        it.isNow = false;
      });
      item.isNow = true;

      // 若該項目不在「今日」也不在「這週」，移入當前開啟的工作桌
      if (!item.isRoutine && item.bucket !== 'today' && item.bucket !== 'week') {
        const parent = getParentItem(item);
        const targetBucket = parent && parent.bucket
          ? parent.bucket
          : (activeWorkbench === 'week' ? 'week' : 'today');
        const itemSize = item.size || guessSize(item.text, item.typeId);

        if (targetBucket === 'today' && (itemSize === 'small' || itemSize === 'micro')) {
          const currentTodaySmallCount = items.filter(it => 
            it.bucket === 'today' && !it.parentId && !it.done && 
            ['small', 'micro'].includes(it.size || guessSize(it.text, it.typeId))
          ).length;
          if (currentTodaySmallCount >= settings.todaySmallLimit) {
            showToast(`今日小任務/試水溫已滿 ${settings.todaySmallLimit} 件，無法將此項目移至今日`);
            item.isNow = false;
            saveItems();
            renderAll();
            return;
          }
        } else if (targetBucket === 'week' && (itemSize === 'medium' || itemSize === 'large')) {
          const currentWeekMedLargeCount = items.filter(it => 
            it.bucket === 'week' && !it.parentId && !it.done && 
            ['medium', 'large'].includes(it.size || guessSize(it.text, it.typeId))
          ).length;
          if (currentWeekMedLargeCount >= settings.weekMediumLargeLimit) {
            showToast(`這週中/大任務已滿 ${settings.weekMediumLargeLimit} 件，無法將此項目移至這週`);
            item.isNow = false;
            saveItems();
            renderAll();
            return;
          }
        }
        item.bucket = targetBucket;
      }
    }

    item.updatedAt = Date.now();
    saveItems();
    renderAll();
  }

  // 完成與反完成切換
  function toggleItemDone(itemId, isChecked) {
    const item = items.find(it => it.id === itemId);
    if (!item || isRoutineStopped(item)) return;

    const cardEl = document.querySelector(`[data-card-id="${itemId}"]`);
    if (cardEl) {
      cardEl.classList.add('is-completing');
    }

    setTimeout(() => {
      if (isRoutineStopped(item)) {
        renderAll();
        return;
      }
      let routineProgress = null;
      if (item.isRoutine) {
        // 不論從卡片、泡泡或 Kairos 完成，都寫入同一份可同步的習慣足跡。
        routineProgress = updateRoutineCompletion(item, isChecked);
      } else {
        item.done = isChecked;
        item.doneAt = isChecked ? Date.now() : null;
      }
      item.updatedAt = Date.now();
      if (isChecked && item.isNow) {
        item.isNow = false;
      }
      if (isChecked) clearLastFocusState(item.id);

      // 若為母任務：一併更新所有子任務
      if (!item.parentId) {
        const subtasks = getSubtasks(item.id);
        subtasks.forEach(sub => {
          sub.done = isChecked;
          sub.doneAt = isChecked ? Date.now() : null;
          sub.updatedAt = Date.now();
        });
      } else {
        // 若為子任務：檢查母任務的所有子任務是否皆完成
        const parent = items.find(it => it.id === item.parentId);
        if (parent) {
          const siblings = getSubtasks(parent.id);
          const allSubsDone = siblings.length > 0 && siblings.every(s => s.done);
          if (allSubsDone) {
            parent.done = true;
            parent.doneAt = Date.now();
            parent.updatedAt = Date.now();
            if (parent.isNow) parent.isNow = false;
          } else if (!isChecked && parent.done) {
            // 若子任務取消打勾，母任務亦恢復未完成
            parent.done = false;
            parent.doneAt = null;
            parent.updatedAt = Date.now();
          }
        }
      }

      saveItems();
      renderAll();
      if (isChecked) {
        if (item.isRoutine) {
          if (item.routineCadence === 'weekly') {
            const target = item.weeklyTarget || 2;
            const suffix = routineProgress > target ? ' · 超額推進' : '';
            showToast(`「${item.text}」本週 ${routineProgress}/${target}${suffix}`);
          } else {
            showToast(`已完成今日習慣「${item.text}」！足跡已記錄`);
          }
        } else {
          showToast(`已完成「${item.text}」，已永久歸檔至歷史檔案庫`);
        }
        if (!item.parentId) {
          setTimeout(() => {
            showPostTaskCheckin(item, false);
          }, 350);
        }
      }
    }, 200);
  }

  function formatDateTimeLocal(timestamp) {
    const date = new Date(timestamp);
    const pad = value => String(value).padStart(2, '0');
    return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
  }

  function openCompletionTimeEditor(itemId) {
    const item = items.find(candidate => candidate.id === itemId);
    const modal = document.getElementById('modalCompletionTime');
    const input = document.getElementById('completionTimeInput');
    if (!item || item.isRoutine || !item.done || !modal || !input) return;
    document.getElementById('completionTimeItemId').value = item.id;
    const parent = getParentItem(item);
    document.getElementById('completionTimeTaskName').textContent = parent
      ? `子任務「${item.text}」· 所屬「${parent.text}」`
      : item.text;
    input.value = formatDateTimeLocal(item.doneAt || Date.now());
    input.max = formatDateTimeLocal(Date.now());
    modal.style.display = 'flex';
    setTimeout(() => input.focus(), 50);
  }

  function closeCompletionTimeEditor() {
    const modal = document.getElementById('modalCompletionTime');
    if (modal) modal.style.display = 'none';
  }

  function saveCompletionTime() {
    const itemId = document.getElementById('completionTimeItemId').value;
    const value = document.getElementById('completionTimeInput').value;
    const item = items.find(candidate => candidate.id === itemId);
    const timestamp = Date.parse(value);
    if (!item || item.isRoutine || !item.done || !Number.isFinite(timestamp)) {
      showToast('請選擇有效的完成日期與時間');
      return;
    }
    if (timestamp > Date.now() + 60000) {
      showToast('完成時間不能晚於現在');
      return;
    }
    item.doneAt = timestamp;
    item.updatedAt = Date.now();
    saveItems();
    closeCompletionTimeEditor();
    renderAll();
    if (analyticsState.activeTab === 'history') renderCompletedTaskHistory();
    showToast('完成時間已更新');
  }

  // 刪除項目 (以 tombstone 標記，防止跨裝置同步時復活)
  function deleteItem(itemId) {
    const item = items.find(it => it.id === itemId);
    if (!item) return;

    const delTime = Date.now();
    tombstones[itemId] = delTime;
    const subtasks = items.filter(it => it.parentId === itemId);
    subtasks.forEach(s => {
      tombstones[s.id] = delTime;
    });

    // 同步刪除子任務
    items = items.filter(it => it.id !== itemId && it.parentId !== itemId);
    saveItems();
    renderAll();
  }

  // 手動新增子任務
  function addSubtask(parentId, subText) {
    if (!subText || !subText.trim()) return;
    const parent = items.find(it => it.id === parentId);
    if (!parent || parent.isRoutine) return;

    items.push({
      id: generateId(),
      text: subText.trim(),
      size: 'small',
      bucket: parent.bucket,
      isNow: false,
      done: false,
      doneAt: null,
      createdAt: Date.now(),
      updatedAt: Date.now(),
      typeId: parent.typeId,
      typeSource: 'user',
      parentId: parent.id,
      aiGenerated: false
    });

    // 若原本母任務是完成的，新增未完成子任務後母任務恢復未完成
    if (parent.done) {
      parent.done = false;
      parent.doneAt = null;
    }
    parent.updatedAt = Date.now();

    saveItems();
    renderAll();
  }

  // 更新項目類型（手動更正）
  function updateItemType(itemId, newTypeId) {
    const item = items.find(it => it.id === itemId);
    if (!item) return;

    item.typeId = newTypeId;
    item.typeSource = 'user'; // 使用者手動設定，不會被之後的 AI 覆蓋
    item.updatedAt = Date.now();

    // 連動未設定類型之子任務
    const subtasks = getSubtasks(item.id);
    subtasks.forEach(sub => {
      if (sub.typeSource !== 'user') {
        sub.typeId = newTypeId;
        sub.updatedAt = Date.now();
      }
    });

    saveItems();
    renderAll();
  }

  // --- 狀態諮詢演算法 (幫我選) ---
  const LEVEL_WEIGHTS = { low: 1, mid: 2, high: 3 };

  function matchCondition(taskType, userState) {
    // 若無類型或未分類，一律視為符合
    if (!taskType) return true;

    const uMind = LEVEL_WEIGHTS[userState.mind] || 2;
    const rMind = LEVEL_WEIGHTS[taskType.minMind] || 1;
    if (uMind < rMind) return false;

    const uBody = LEVEL_WEIGHTS[userState.body] || 2;
    const rBody = LEVEL_WEIGHTS[taskType.minBody] || 1;
    if (uBody < rBody) return false;

    // 可用時間計算（若 1 小時內有事，最多算 60 分鐘）
    let availableTime = userState.time;
    if (userState.later === 'within1h') {
      availableTime = Math.min(availableTime, 60);
    }
    if (availableTime < (taskType.minTime || 0)) return false;

    // 地點判斷
    if (taskType.places && !taskType.places.includes('any')) {
      if (!taskType.places.includes(userState.place)) {
        return false;
      }
    }

    return true;
  }

  function getConsultCandidates(userState) {
    // 取得候選庫：未完成的「這週」項目（及可選的「保溫」項目）。
    // 有子任務時，改以每個未完成子任務作為可獨立推薦的候選。
    const candidateTopItems = items.filter(it => {
      if (it.done || it.parentId) return false;
      if (it.bucket === 'today' || it.bucket === 'week') return true;
      if (settings.includeKeepInConsult && it.bucket === 'keep') return true;
      return false;
    });

    const matchedEntries = [];

    for (const item of candidateTopItems) {
      const subtasks = getSubtasks(item.id).filter(s => !s.done);
      if (subtasks.length > 0) {
        // 若有未完成子任務，個別比對
        for (const sub of subtasks) {
          const effectiveTypeId = sub.typeId || item.typeId;
          const typeObj = getTypeById(effectiveTypeId);
          if (matchCondition(typeObj, userState)) {
            matchedEntries.push({
              id: sub.id,
              subtaskId: sub.id,
              displayText: getRecommendationDisplayText(sub),
              recommendationTag: getRecommendationTag(sub),
              typeId: effectiveTypeId,
              itemRef: sub,
              parentRef: item
            });
          }
        }
      } else {
        // 無子任務，比對母任務本身
        const typeObj = getTypeById(item.typeId);
        if (matchCondition(typeObj, userState)) {
          matchedEntries.push({
            id: item.id,
            subtaskId: null,
            displayText: item.text,
            recommendationTag: null,
            typeId: item.typeId,
            itemRef: item
          });
        }
      }
    }

    return matchedEntries;
  }

  // --- 專注鎖定與本機沉浸計時 ---
  function getTaskFocusDurationMinutes(item) {
    if (!item) return 25;
    if (typeof item.estimateMinutes === 'number' && item.estimateMinutes > 0) {
      return item.estimateMinutes;
    }
    const size = item.size || guessSize(item.text, item.typeId);
    if (size === 'micro') return 10;
    if (size === 'small') return 25;
    if (size === 'medium') return 50;
    if (size === 'large') return 90;
    return 25;
  }

  // --- Kairos 沉浸引擎日誌與工時記錄 (v2.0) ---
  function getFocusSessions() {
    try {
      const saved = localStorage.getItem(STORAGE_KEY_FOCUS_SESSIONS);
      return saved ? SyncEngine.sanitizeFocusSessions(JSON.parse(saved)) : [];
    } catch (e) {
      return [];
    }
  }

  function saveFocusSessions(sessions) {
    try {
      localStorage.setItem(STORAGE_KEY_FOCUS_SESSIONS, JSON.stringify(SyncEngine.sanitizeFocusSessions(sessions)));
    } catch (e) {
      console.warn('儲存專注紀錄失敗:', e);
    }
  }

  function logFocusSession(item, elapsedSeconds, status, reason = '') {
    try {
      const logs = getFocusSessions();
      const record = {
        id: generateId(),
        taskId: item ? item.id : null,
        taskText: item ? item.text : '未知任務',
        startedAt: kairosSession.startedAt || (Date.now() - (elapsedSeconds || 0) * 1000),
        endedAt: Date.now(),
        elapsedSeconds: Math.max(0, elapsedSeconds || 0),
        elapsedMinutes: Math.round(((elapsedSeconds || 0) / 60) * 10) / 10,
        status: status, // 'COMPLETED' | 'ABORTED_TOO_LARGE' | 'ABORTED_POSTPONE' | 'ABORTED_QUIT'
        reason: reason || '',
        note: kairosSession.pauseResumeNote || ''
      };
      logs.unshift(record);
      if (logs.length > 500) logs.length = 500;
      saveFocusSessions(logs);
    } catch (e) {
      console.warn('儲存專注紀錄失敗:', e);
    }
  }

  function formatElapsedMinutes(sec) {
    const m = Math.floor(sec / 60);
    return `${String(m).padStart(2, '0')}m`;
  }

  function updateKairosTimerDisplay() {
    const el = document.getElementById('kairosTimerDisplay');
    if (el) {
      el.textContent = formatElapsedMinutes(kairosSession.elapsedSeconds);
    }
    // 相容舊版 banner
    const oldEl = document.getElementById('focusTimerDisplay');
    if (oldEl) {
      oldEl.textContent = formatElapsedMinutes(kairosSession.elapsedSeconds);
    }
  }

  function broadcastFocusToExtension(action, payload) {
    try {
      window.postMessage({
        type: 'TASKDESK_FOCUS_EVENT',
        action: action,
        payload: payload || null
      }, window.location.origin);
    } catch (e) {}
  }

  function updateFocusGuardStatusBadge() {
    const badge = document.getElementById('focusGuardStatusBadge');
    if (!badge) return;
    if (window.AndroidWidgetBridge && typeof window.AndroidWidgetBridge.isAccessibilityGranted === 'function') {
      try {
        const granted = window.AndroidWidgetBridge.isAccessibilityGranted();
        if (granted) {
          badge.textContent = 'Android 守護中 (已阻擋分心 App)';
          badge.style.color = '#2dd4bf';
          badge.style.borderColor = 'rgba(45, 212, 191, 0.4)';
          return;
        } else {
          badge.textContent = 'Android 守護未授權 (請至設定開啟)';
          badge.style.color = '#f59e0b';
          badge.style.borderColor = 'rgba(245, 158, 11, 0.4)';
          return;
        }
      } catch (e) {}
    }
    if (guardianExtensionOnline) {
      badge.textContent = 'Guardian 擴充守護中 (已阻擋分心網站)';
      badge.style.color = '#2dd4bf';
      badge.style.borderColor = 'rgba(45, 212, 191, 0.4)';
    } else {
      badge.textContent = '站內專注鎖定中';
      badge.style.color = 'var(--accent-primary)';
      badge.style.borderColor = 'rgba(14, 165, 233, 0.3)';
    }
  }

  function setTrustState(id, text, tone) {
    const el = document.getElementById(id);
    if (!el) return;
    el.textContent = text;
    el.classList.remove('is-on', 'is-warn', 'is-off');
    if (tone) el.classList.add(tone);
  }

  function updateGuardianTrustDashboard() {
    applyPlatformVisibility();
    const isAndroidApp = isAndroidAppRuntime();
    setTrustState(
      'trustFocusLockState',
      settings.focusLockEnabled !== false ? '啟用' : '關閉',
      settings.focusLockEnabled !== false ? 'is-on' : 'is-off'
    );
    setTrustState(
      'trustExtensionState',
      guardianExtensionOnline ? '已連線' : '未偵測',
      guardianExtensionOnline ? 'is-on' : 'is-off'
    );

    if (isAndroidApp) {
      let androidGranted = false;
      let androidAvailable = false;
      if (window.AndroidWidgetBridge && typeof window.AndroidWidgetBridge.isAccessibilityGranted === 'function') {
        androidAvailable = true;
        try {
          androidGranted = !!window.AndroidWidgetBridge.isAccessibilityGranted();
        } catch (e) {
          androidGranted = false;
        }
      }
      setTrustState(
        'trustAndroidState',
        androidGranted ? '已授權' : (androidAvailable ? '待授權' : '未安裝'),
        androidGranted ? 'is-on' : (androidAvailable ? 'is-warn' : 'is-off')
      );
    }
    setTrustState(
      'trustTokenState',
      syncConfig.githubToken ? '已保存' : '未保存',
      syncConfig.githubToken ? 'is-warn' : 'is-off'
    );
    setTrustState(
      'trustPinState',
      settings.pinLock ? '已啟用' : '關閉',
      settings.pinLock ? 'is-warn' : 'is-off'
    );

    const focusButton = document.getElementById('btnToggleFocusGuardian');
    if (focusButton) {
      focusButton.textContent = settings.focusLockEnabled !== false ? '關閉站內鎖定' : '開啟站內鎖定';
    }
    const tokenButton = document.getElementById('btnClearGuardianToken');
    if (tokenButton) {
      tokenButton.disabled = !syncConfig.githubToken;
      tokenButton.textContent = syncConfig.githubToken ? '清除 Token' : '尚未保存 Token';
    }
    const pinButton = document.getElementById('btnTogglePinGuardian');
    if (pinButton) {
      pinButton.textContent = settings.pinLock ? '關閉 PIN 鎖' : '前往 PIN 設定';
    }
    if (isAndroidApp) {
      const androidButton = document.getElementById('btnTrustAndroidAction');
      const androidBridgeAvailable = !!(window.AndroidWidgetBridge
        && typeof window.AndroidWidgetBridge.openAccessibilitySettings === 'function');
      if (androidButton) {
        androidButton.disabled = !androidBridgeAvailable;
        androidButton.textContent = androidBridgeAvailable ? '前往 Android 設定' : '僅限 Android App';
      }
    }
  }

  function requestGuardianExtensionStatus() {
    try {
      window.postMessage({ type: 'TASKDESK_GET_GUARDIAN_STATUS' }, window.location.origin);
    } catch (e) {}
  }

  // Done 完成時的微慶祝動畫 (Web Audio + CSS Particles)
  function triggerMicroCelebration() {
    const container = document.getElementById('kairosCelebration');
    if (!container) return;
    container.innerHTML = '';
    container.style.display = 'block';

    const colors = ['#10b981', '#38bdf8', '#fbbf24', '#a855f7', '#ec4899', '#34d399', '#60a5fa'];
    const count = 36;
    const cx = window.innerWidth / 2;
    const cy = window.innerHeight / 2;

    for (let i = 0; i < count; i++) {
      const p = document.createElement('div');
      p.className = 'kairos-celebration-particle';
      const angle = (Math.PI * 2 * i) / count + (Math.random() * 0.4 - 0.2);
      const dist = 120 + Math.random() * 260;
      const dx = Math.cos(angle) * dist;
      const dy = Math.sin(angle) * dist - (30 + Math.random() * 60);
      p.style.left = `${cx}px`;
      p.style.top = `${cy}px`;
      p.style.setProperty('--dx', `${dx}px`);
      p.style.setProperty('--dy', `${dy}px`);
      p.style.background = colors[i % colors.length];
      p.style.animationDuration = `${0.65 + Math.random() * 0.4}s`;
      container.appendChild(p);
    }

    // Web Audio 柔和慶祝和弦
    try {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (AudioCtx) {
        const ctx = new AudioCtx();
        const notes = [523.25, 659.25, 783.99, 1046.50]; // C5, E5, G5, C6
        notes.forEach((freq, idx) => {
          const osc = ctx.createOscillator();
          const gain = ctx.createGain();
          osc.type = 'sine';
          osc.frequency.setValueAtTime(freq, ctx.currentTime + idx * 0.08);
          gain.gain.setValueAtTime(0.08, ctx.currentTime + idx * 0.08);
          gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + idx * 0.08 + 0.35);
          osc.connect(gain);
          gain.connect(ctx.destination);
          osc.start(ctx.currentTime + idx * 0.08);
          osc.stop(ctx.currentTime + idx * 0.08 + 0.36);
        });
      }
    } catch (e) {}

    setTimeout(() => {
      container.style.display = 'none';
      container.innerHTML = '';
    }, 1200);
  }

  function syncKairosElapsedSeconds() {
    if (kairosSession.status === 'FOCUSING' && kairosSession.currentSliceStart) {
      const slice = Math.max(0, Math.floor((Date.now() - kairosSession.currentSliceStart) / 1000));
      kairosSession.elapsedSeconds = (kairosSession.accumulatedSeconds || 0) + slice;
    } else {
      kairosSession.elapsedSeconds = kairosSession.accumulatedSeconds || 0;
    }
  }

  function startFocusTimer(item) {
    if (focusTimerInterval) {
      clearInterval(focusTimerInterval);
      focusTimerInterval = null;
    }
    const now = Date.now();
    activeFocusTaskId = item.id;
    kairosSession.status = 'FOCUSING';
    kairosSession.taskId = item.id;
    kairosSession.accumulatedSeconds = 0;
    kairosSession.currentSliceStart = now;
    kairosSession.startedAt = now;
    kairosSession.elapsedSeconds = 0;
    kairosSession.pauseResumeNote = '';

    updateKairosTimerDisplay();

    const durMinutes = getTaskFocusDurationMinutes(item);
    broadcastFocusToExtension('START', {
      id: item.id,
      text: item.text,
      durMinutes: durMinutes,
      startedAt: now
    });
    if (window.AndroidWidgetBridge && typeof window.AndroidWidgetBridge.setFocusActive === 'function') {
      try {
        window.AndroidWidgetBridge.setFocusActive(true, item.text);
      } catch (e) {}
    }

    focusTimerInterval = setInterval(() => {
      if (kairosSession.status === 'FOCUSING') {
        syncKairosElapsedSeconds();
        updateKairosTimerDisplay();
      }
    }, 1000);
  }

  function stopFocusTimer() {
    syncKairosElapsedSeconds();
    if (focusTimerInterval) {
      clearInterval(focusTimerInterval);
      focusTimerInterval = null;
    }
    activeFocusTaskId = null;
    kairosSession.status = 'IDLE';
    kairosSession.taskId = null;
    kairosSession.currentSliceStart = null;
    broadcastFocusToExtension('STOP');
    if (window.AndroidWidgetBridge && typeof window.AndroidWidgetBridge.setFocusActive === 'function') {
      try {
        window.AndroidWidgetBridge.setFocusActive(false, '');
      } catch (e) {}
    }
  }

  // 渲染本機專注面板；不依賴外部 Kairos 服務。
  function renderFocusLockBanner() {
    const overlay = document.getElementById('kairosOverlay');
    const dock = document.getElementById('deskDrawersDock');
    const nowItem = items.find(item => item.isNow && !item.done);

    if (!nowItem || !settings.focusLockEnabled) {
      if (overlay) overlay.style.display = 'none';
      document.body.classList.remove('body-focus-active', 'body-kairos-active');
      if (dock) dock.classList.remove('locked-by-focus');
      if (activeFocusTaskId) stopFocusTimer();
      return;
    }

    if (overlay) {
      overlay.classList.remove('kairos-exiting');
      overlay.style.display = 'flex';
    }
    document.body.classList.add('body-focus-active', 'body-kairos-active');
    if (dock) dock.classList.add('locked-by-focus');

    const title = document.getElementById('focusTaskTitle');
    const meta = document.getElementById('focusTaskMeta');
    if (title) title.textContent = nowItem.text;
    if (meta) {
      const type = getTypeById(nowItem.typeId);
      const quadrant = getQuadrantInfo(nowItem);
      const sizes = { micro: '試水溫 5-10m', small: '小 15-30m', medium: '中 1-2h', large: '大 2h+' };
      meta.textContent = `${sizes[nowItem.size] || '試水溫'} · ${quadrant ? quadrant.badge : '核心深耕'} · ${type ? type.name : '未分類'}`;
    }

    const subtasksWrap = document.getElementById('kairosSubtasksWrap');
    if (subtasksWrap) {
      const subtasks = getSubtasks(nowItem.id);
      subtasksWrap.innerHTML = '';
      subtasksWrap.style.display = subtasks.length ? 'flex' : 'none';
      subtasks.forEach(subtask => {
        const row = document.createElement('label');
        row.className = `kairos-subtask-item ${subtask.done ? 'done' : ''}`;
        const checkbox = document.createElement('input');
        checkbox.type = 'checkbox';
        checkbox.className = 'kairos-subtask-check';
        checkbox.checked = !!subtask.done;
        checkbox.addEventListener('change', () => toggleItemDone(subtask.id, checkbox.checked));
        const text = document.createElement('span');
        text.className = 'kairos-subtask-title';
        text.textContent = subtask.text;
        row.append(checkbox, text);
        subtasksWrap.appendChild(row);
      });
    }

    if (activeFocusTaskId !== nowItem.id) {
      startFocusTimer(nowItem);
    }
    updateFocusGuardStatusBadge();
  }

  // --- Kairos 沉浸模式動作處理器 (Done / Pause / Resume / Abort / Brain Dump) ---
  function handleKairosDone() {
    syncKairosElapsedSeconds();
    const nowItem = items.find(it => it.isNow && !it.done);
    if (!nowItem) return;
    const elapsed = kairosSession.elapsedSeconds;
    logFocusSession(nowItem, elapsed, 'COMPLETED');
    triggerMicroCelebration();
    toggleItemDone(nowItem.id, true);

    const overlay = document.getElementById('kairosOverlay');
    if (overlay) {
      overlay.classList.add('kairos-exiting');
      setTimeout(() => {
        overlay.classList.remove('kairos-exiting');
        renderAll();
      }, 280);
    } else {
      renderAll();
    }
    const minText = Math.floor(elapsed / 60);
    showToast(`辛苦了！本次專注 ${minText > 0 ? minText + ' 分鐘' : elapsed + ' 秒'}。做得好！建議稍作休息伸展。`);
  }

  function handleKairosPause() {
    if (kairosSession.status === 'FOCUSING' && kairosSession.currentSliceStart) {
      kairosSession.accumulatedSeconds += Math.max(0, Math.floor((Date.now() - kairosSession.currentSliceStart) / 1000));
      kairosSession.currentSliceStart = null;
    }
    kairosSession.status = 'PAUSED';
    syncKairosElapsedSeconds();
    broadcastFocusToExtension('PAUSE');

    const overlay = document.getElementById('kairosOverlay');
    const breathing = document.getElementById('kairosBreathingState');
    const actions = document.getElementById('kairosActions');
    const statusLabel = document.getElementById('kairosStatusLabel');
    if (overlay) overlay.classList.add('is-paused');
    if (breathing) breathing.style.display = 'flex';
    if (actions) actions.style.display = 'none';
    if (statusLabel) statusLabel.textContent = '暫停中';
    const resumeNoteInput = document.getElementById('kairosResumeNote');
    if (resumeNoteInput) {
      resumeNoteInput.value = kairosSession.pauseResumeNote || '';
      setTimeout(() => resumeNoteInput.focus(), 100);
    }
  }

  function captureKairosResumeNote() {
    const resumeNoteInput = document.getElementById('kairosResumeNote');
    if (resumeNoteInput) {
      kairosSession.pauseResumeNote = resumeNoteInput.value.trim().slice(0, 600);
    }
    return kairosSession.pauseResumeNote || '';
  }

  function handleKairosResume() {
    const resumeNoteInput = document.getElementById('kairosResumeNote');
    const noteVal = resumeNoteInput ? resumeNoteInput.value.trim() : '';
    kairosSession.pauseResumeNote = noteVal;

    const overlay = document.getElementById('kairosOverlay');
    const breathing = document.getElementById('kairosBreathingState');
    const actions = document.getElementById('kairosActions');
    const statusLabel = document.getElementById('kairosStatusLabel');

    if (noteVal) {
      const toast = document.createElement('div');
      toast.className = 'kairos-resume-note-toast';
      toast.textContent = `接關提醒：${noteVal}`;
      document.body.appendChild(toast);
      setTimeout(() => {
        if (toast.parentNode) toast.parentNode.removeChild(toast);
      }, 2800);
    }

    if (overlay) overlay.classList.remove('is-paused');
    if (breathing) breathing.style.display = 'none';
    if (actions) actions.style.display = 'flex';
    if (statusLabel) statusLabel.textContent = '專注中';
    kairosSession.currentSliceStart = Date.now();
    kairosSession.status = 'FOCUSING';
    syncKairosElapsedSeconds();
    updateKairosTimerDisplay();
    broadcastFocusToExtension('RESUME');
  }

  function handleKairosAbort() {
    syncKairosElapsedSeconds();
    const modal = document.getElementById('kairosAbortModal');
    const elapsedEl = document.getElementById('kairosAbortElapsed');
    if (elapsedEl) {
      elapsedEl.textContent = Math.floor(kairosSession.elapsedSeconds / 60);
    }
    if (modal) modal.style.display = 'flex';
  }

  function closeKairosAbortModal() {
    const modal = document.getElementById('kairosAbortModal');
    if (modal) modal.style.display = 'none';
  }

  function executeAbort(actionType) {
    syncKairosElapsedSeconds();
    closeKairosAbortModal();
    const nowItem = items.find(it => it.isNow && !it.done);
    if (!nowItem) return;
    const elapsed = kairosSession.elapsedSeconds;
    const resumeNote = captureKairosResumeNote();

    if (actionType === 'TOO_LARGE') {
      logFocusSession(nowItem, elapsed, 'ABORTED_TOO_LARGE', '任務過大需拆解');
      updateLastFocusState(nowItem, resumeNote);
      nowItem.isNow = false;
      nowItem.updatedAt = Date.now();
      saveItems();
      renderAll();
      showToast('已退回看板，已保留進度，建議為此任務新增子步驟。');
    } else if (actionType === 'POSTPONE') {
      logFocusSession(nowItem, elapsed, 'ABORTED_POSTPONE', '延後先擱著');
      updateLastFocusState(nowItem, resumeNote);
      nowItem.isNow = false;
      nowItem.updatedAt = Date.now();
      saveItems();
      renderAll();
      showToast('已暫停專注，任務保留在工作桌。');
    } else if (actionType === 'QUIT') {
      logFocusSession(nowItem, elapsed, 'ABORTED_QUIT', '不想做了退出');
      updateLastFocusState(nowItem, resumeNote);
      nowItem.isNow = false;
      nowItem.updatedAt = Date.now();
      saveItems();
      renderAll();
      showToast('已退出專注，辛苦了，隨時可以回來。');
    }
  }

  // 大腦暫存器 (Brain Dump)
  function openBrainDump() {
    const dump = document.getElementById('kairosbrainDump');
    const input = document.getElementById('kairosbrainDumpInput');
    if (!dump || !input) return;
    dump.style.display = 'block';
    input.value = '';
    setTimeout(() => input.focus(), 50);
  }

  function closeBrainDump() {
    const dump = document.getElementById('kairosbrainDump');
    if (dump) dump.style.display = 'none';
  }

  function submitBrainDump() {
    const input = document.getElementById('kairosbrainDumpInput');
    if (!input) return;
    const text = input.value.trim();
    if (!text) {
      closeBrainDump();
      return;
    }
    const keywordGuessedType = guessTypeByKeywords(text);
    const itemSize = guessSize(text, keywordGuessedType);
    const newItem = {
      id: generateId(),
      text: text,
      size: itemSize,
      bucket: 'inbox',
      isNow: false,
      done: false,
      doneAt: null,
      createdAt: Date.now(),
      updatedAt: Date.now(),
      typeId: keywordGuessedType,
      typeSource: 'rule',
      parentId: null,
      aiGenerated: false,
      quadrant: getComputedQuadrant({ text: text, size: itemSize }),
      deadline: null
    };
    items.unshift(newItem);
    saveItems();
    renderAll();
    input.value = '';
    closeBrainDump();
    showToast('雜念已存入收集箱');
  }

  // --- 專注與工時分析儀表板 (Focus Analytics Dashboard) ---
  let analyticsState = {
    timeRange: 'today', // 'today' | 'week' | 'month' | 'all'
    activeTab: 'overview', // 'overview' | 'intent' | 'friction' | 'logs' | 'history'
    historyView: 'timeline',
    historyMonth: new Date(new Date().getFullYear(), new Date().getMonth(), 1),
    historyDate: '',
    historyQuery: '',
    historyType: ''
  };

  function escapeHtml(str) {
    if (!str) return '';
    return String(str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#039;');
  }

  function openAnalyticsModal() {
    const modal = document.getElementById('modalAnalytics');
    if (modal) modal.style.display = 'flex';
    renderAnalyticsDashboard();
  }

  function closeAnalyticsModal() {
    const modal = document.getElementById('modalAnalytics');
    if (modal) modal.style.display = 'none';
  }

  function setAnalyticsTimeRange(range) {
    analyticsState.timeRange = range;
    const filterBtns = document.querySelectorAll('#analyticsTimeFilter .analytics-filter-btn');
    filterBtns.forEach(btn => {
      btn.classList.toggle('active', btn.dataset.range === range);
    });
    renderAnalyticsDashboard();
  }

  function switchAnalyticsTab(tabId) {
    analyticsState.activeTab = tabId;
    const tabBtns = document.querySelectorAll('.analytics-tabs-bar .analytics-tab-btn');
    tabBtns.forEach(btn => {
      btn.classList.toggle('active', btn.dataset.tab === tabId);
    });
    const activeTabButton = document.querySelector(`.analytics-tab-btn[data-tab="${tabId}"]`);
    if (activeTabButton && typeof activeTabButton.scrollIntoView === 'function') {
      activeTabButton.scrollIntoView({ behavior: 'smooth', block: 'nearest', inline: 'nearest' });
    }
    const panels = {
      overview: document.getElementById('panelAnalyticsOverview'),
      intent: document.getElementById('panelAnalyticsIntent'),
      friction: document.getElementById('panelAnalyticsFriction'),
      logs: document.getElementById('panelAnalyticsLogs'),
      history: document.getElementById('panelAnalyticsHistory')
    };
    Object.keys(panels).forEach(key => {
      if (panels[key]) panels[key].style.display = key === tabId ? 'flex' : 'none';
    });
    if (tabId === 'history') renderCompletedTaskHistory();
  }

  function getFilteredFocusSessions() {
    const all = getFocusSessions();
    const now = new Date();
    const range = analyticsState.timeRange;

    if (range === 'all') return all;

    let startMs = 0;
    if (range === 'today') {
      const todayStart = new Date(now.getFullYear(), now.getMonth(), now.getDate());
      startMs = todayStart.getTime();
    } else if (range === 'week') {
      const d = new Date(now);
      const day = d.getDay();
      const diff = d.getDate() - day + (day === 0 ? -6 : 1); // Monday
      const monday = new Date(d.setDate(diff));
      monday.setHours(0, 0, 0, 0);
      startMs = monday.getTime();
    } else if (range === 'month') {
      const monthStart = new Date(now.getFullYear(), now.getMonth(), 1);
      startMs = monthStart.getTime();
    }

    return all.filter(s => (s.startedAt || s.endedAt) >= startMs);
  }

  function formatDurationZh(totalSec) {
    const m = Math.floor((totalSec || 0) / 60);
    const h = Math.floor(m / 60);
    const remainM = m % 60;
    if (h > 0) {
      return `${h}h ${remainM}m`;
    }
    return `${m}m`;
  }

  let currentHeatmapTrack = 'routines'; // 'routines' | 'focus' | 'all'

  function renderAnalyticsDashboard() {
    const sessions = getFilteredFocusSessions();
    renderAnalyticsOverview(sessions);
    renderActivityHeatmap(currentHeatmapTrack);
    renderAnalyticsIntent(sessions);
    renderAnalyticsFriction(sessions);
    renderAnalyticsLogs(sessions);
    if (analyticsState.activeTab === 'history') renderCompletedTaskHistory();
  }

  function renderActivityHeatmap(track = 'routines') {
    currentHeatmapTrack = track;
    const grid = document.getElementById('activityHeatmapGrid');
    if (!grid) return;
    grid.innerHTML = '';

    document.querySelectorAll('.heatmap-track-btn').forEach(btn => {
      btn.classList.toggle('active', btn.dataset.track === track);
    });

    const today = new Date();
    const dayOfWeek = (today.getDay() + 6) % 7;
    const startOfCurrentWeek = new Date(today);
    startOfCurrentWeek.setDate(today.getDate() - dayOfWeek);
    startOfCurrentWeek.setHours(0, 0, 0, 0);

    const weeks = [];
    for (let w = 15; w >= 0; w--) {
      const weekStartDate = new Date(startOfCurrentWeek);
      weekStartDate.setDate(startOfCurrentWeek.getDate() - w * 7);
      const days = [];
      for (let d = 0; d < 7; d++) {
        const cur = new Date(weekStartDate);
        cur.setDate(weekStartDate.getDate() + d);
        const y = cur.getFullYear();
        const m = String(cur.getMonth() + 1).padStart(2, '0');
        const dayNum = String(cur.getDate()).padStart(2, '0');
        const dateStr = `${y}-${m}-${dayNum}`;
        days.push({
          date: cur,
          dateStr: dateStr,
          dayIndex: d,
          isFuture: cur > today
        });
      }
      weeks.push({
        weekKey: getWeekKey(weekStartDate),
        startDate: weekStartDate,
        days: days
      });
    }

    // 1. 常規與習慣完成統計
    const habitCountsByDate = {};
    const habitNamesByDate = {};
    items.forEach(r => {
      SyncEngine.sanitizeRoutineCompletions(r.routineCompletions).forEach(({ date: d }) => {
        habitCountsByDate[d] = (habitCountsByDate[d] || 0) + 1;
        if (!habitNamesByDate[d]) habitNamesByDate[d] = [];
        if (!habitNamesByDate[d].includes(r.text)) habitNamesByDate[d].push(r.text);
      });
    });

    // 2. 深度專注工時統計
    const allSessions = getFocusSessions();
    const focusMinutesByDate = {};
    allSessions.forEach(sess => {
      if (sess.startedAt) {
        const d = new Date(sess.startedAt);
        const y = d.getFullYear();
        const m = String(d.getMonth() + 1).padStart(2, '0');
        const dayNum = String(d.getDate()).padStart(2, '0');
        const dStr = `${y}-${m}-${dayNum}`;
        const mins = Math.round((sess.elapsedSeconds || 0) / 60);
        focusMinutesByDate[dStr] = (focusMinutesByDate[dStr] || 0) + mins;
      }
    });

    weeks.forEach(week => {
      const col = document.createElement('div');
      col.className = 'heatmap-week-col';

      const header = document.createElement('div');
      header.className = 'heatmap-col-header';
      const firstDay = week.days[0].date;
      if (firstDay.getDate() <= 7) {
        header.textContent = `${firstDay.getMonth() + 1}月`;
      }
      col.appendChild(header);

      week.days.forEach(day => {
        const cell = document.createElement('div');
        cell.className = 'heatmap-cell';
        cell.dataset.date = day.dateStr;

        if (day.isFuture) {
          cell.style.opacity = '0.12';
          cell.style.cursor = 'default';
        } else {
          const habits = habitCountsByDate[day.dateStr] || 0;
          const focusMins = focusMinutesByDate[day.dateStr] || 0;

          let level = 0;
          if (track === 'routines') {
            if (habits >= 3) level = 4;
            else if (habits === 2) level = 3;
            else if (habits === 1) level = 2;
          } else if (track === 'focus') {
            if (focusMins >= 90) level = 4;
            else if (focusMins >= 45) level = 3;
            else if (focusMins >= 20) level = 2;
            else if (focusMins > 0) level = 1;
          } else {
            const score = habits * 25 + focusMins;
            if (score >= 90) level = 4;
            else if (score >= 45) level = 3;
            else if (score >= 20) level = 2;
            else if (score > 0) level = 1;
          }

          cell.classList.add(`level-${level}`);

          const dayNames = ['週一', '週二', '週三', '週四', '週五', '週六', '週日'];
          const dayName = dayNames[day.dayIndex];
          const habitList = (habitNamesByDate[day.dateStr] || []).join('、');
          const detailStr = `${day.dateStr} (${dayName}) · 常規習慣 ${habits} 項${habitList ? ` [${habitList}]` : ''} · 深度專注 ${focusMins}m`;

          cell.title = detailStr;
          const showDetail = () => {
            const detailEl = document.getElementById('heatmapSelectedDetail');
            if (detailEl) detailEl.textContent = detailStr;
          };
          cell.addEventListener('mouseenter', showDetail);
          cell.addEventListener('click', showDetail);
        }
        col.appendChild(cell);
      });
      grid.appendChild(col);
    });
  }

  function getCompletedTaskHistory() {
    return SyncEngine.getCompletedTaskHistoryRecords(items)
      .map(record => Object.assign(record, {
        typeId: getHistoryTaskTypeId(record.item)
      }));
  }

  function getHistoryTaskTypeId(item) {
    const parent = getParentItem(item);
    return item.typeId || (parent && parent.typeId) || guessTypeByKeywords(item.text) || 'other';
  }

  function getHistoryTaskTypeName(typeId) {
    const typeObj = getTypeById(typeId);
    return typeObj ? typeObj.name : '其他';
  }

  function getHistoryDateKey(timestamp) {
    return new Date(timestamp).toLocaleDateString('sv-SE');
  }

  function getHistoryRelationText(record) {
    if (!record.parent) return '主任務';
    return `子任務 · 所屬「${record.parent.text}」`;
  }

  function getFilteredCompletedTaskHistory() {
    const dateFilter = analyticsState.historyDate;
    const query = (analyticsState.historyQuery || '').trim().toLowerCase();
    const typeFilter = analyticsState.historyType;

    return getCompletedTaskHistory().filter(record => {
      if (dateFilter && getHistoryDateKey(record.timestamp) !== dateFilter) return false;
      if (typeFilter && record.typeId !== typeFilter) return false;
      if (query) {
        const haystack = [
          record.item.text,
          record.parent ? record.parent.text : '',
          getHistoryTaskTypeName(record.typeId),
          getHistoryRelationText(record)
        ].join(' ').toLowerCase();
        if (!haystack.includes(query)) return false;
      }
      return true;
    });
  }

  function formatHistoryDate(timestamp) {
    return new Intl.DateTimeFormat('zh-TW', {
      year: 'numeric', month: 'long', day: 'numeric', weekday: 'short'
    }).format(new Date(timestamp));
  }

  function formatHistoryTime(timestamp) {
    return new Intl.DateTimeFormat('zh-TW', { hour: '2-digit', minute: '2-digit' })
      .format(new Date(timestamp));
  }

  function createHistoryTaskRow(record) {
    const item = record.item;
    const row = document.createElement('div');
    row.className = 'history-task-row';
    const time = document.createElement('button');
    time.type = 'button';
    time.className = 'history-time-edit';
    time.textContent = formatHistoryTime(record.timestamp);
    time.title = '調整完成時間';
    time.addEventListener('click', () => openCompletionTimeEditor(item.id));
    const body = document.createElement('div');
    body.className = 'history-task-body';
    const name = document.createElement('span');
    name.className = 'history-task-name';
    name.textContent = record.parent ? `- ${item.text}` : item.text;
    const meta = document.createElement('span');
    meta.className = 'history-task-meta';
    meta.textContent = `${getHistoryRelationText(record)} · ${getHistoryTaskTypeName(record.typeId)}`;
    const edit = document.createElement('button');
    edit.type = 'button';
    edit.className = 'history-completion-edit';
    edit.textContent = '調整完成時間';
    edit.addEventListener('click', () => openCompletionTimeEditor(item.id));
    body.append(name, meta, edit);
    row.append(time, body);
    return row;
  }

  function renderCompletedTaskHistory() {
    const completed = getFilteredCompletedTaskHistory();
    const timeline = document.getElementById('historyTimelineView');
    const calendar = document.getElementById('historyCalendarView');
    if (!timeline || !calendar) return;
    renderHistoryFilters();
    document.querySelectorAll('.history-view-btn').forEach(btn => {
      btn.classList.toggle('active', btn.dataset.historyView === analyticsState.historyView);
    });
    timeline.style.display = analyticsState.historyView === 'timeline' ? 'block' : 'none';
    calendar.style.display = analyticsState.historyView === 'calendar' ? 'block' : 'none';
    if (analyticsState.historyView === 'timeline') renderHistoryTimeline(completed, timeline);
    else renderHistoryCalendar(completed, calendar);
  }

  function renderHistoryFilters() {
    const dateInput = document.getElementById('historyDateFilter');
    const queryInput = document.getElementById('historyKeywordFilter');
    const typeSelect = document.getElementById('historyTypeFilter');
    if (dateInput && dateInput.value !== analyticsState.historyDate) dateInput.value = analyticsState.historyDate;
    if (queryInput && queryInput.value !== analyticsState.historyQuery) queryInput.value = analyticsState.historyQuery;
    if (typeSelect) {
      const typeCounts = new Map();
      getCompletedTaskHistory().forEach(record => {
        typeCounts.set(record.typeId, (typeCounts.get(record.typeId) || 0) + 1);
      });
      const options = ['<option value="">全部類型</option>'];
      Array.from(typeCounts.keys())
        .sort((a, b) => getHistoryTaskTypeName(a).localeCompare(getHistoryTaskTypeName(b), 'zh-Hant'))
        .forEach(typeId => {
          const selected = typeId === analyticsState.historyType ? ' selected' : '';
          options.push(`<option value="${escapeHtml(typeId)}"${selected}>${escapeHtml(getHistoryTaskTypeName(typeId))} (${typeCounts.get(typeId)})</option>`);
        });
      typeSelect.innerHTML = options.join('');
    }
  }

  function renderHistoryTimeline(completed, container) {
    container.innerHTML = '';
    if (!completed.length) {
      const hasAnyDoneAt = getCompletedTaskHistory().length > 0;
      container.innerHTML = `<div class="analytics-empty-hint">${hasAnyDoneAt ? '沒有符合篩選條件的完成任務' : '尚無含完成時間的任務紀錄'}</div>`;
      return;
    }
    const groups = new Map();
    completed.forEach(record => {
      const key = new Date(record.timestamp).toLocaleDateString('sv-SE');
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key).push(record);
    });
    groups.forEach(dayItems => {
      const section = document.createElement('section');
      section.className = 'history-day-group';
      const title = document.createElement('h4');
      title.textContent = formatHistoryDate(dayItems[0].timestamp);
      section.appendChild(title);
      dayItems.forEach(record => section.appendChild(createHistoryTaskRow(record)));
      container.appendChild(section);
    });
  }

  function renderHistoryCalendar(completed, container) {
    const month = analyticsState.historyMonth;
    const year = month.getFullYear();
    const monthIndex = month.getMonth();
    const monthItems = completed.filter(record => {
      const date = new Date(record.timestamp);
      return date.getFullYear() === year && date.getMonth() === monthIndex;
    });
    const byDay = new Map();
    monthItems.forEach(record => {
      const day = new Date(record.timestamp).getDate();
      if (!byDay.has(day)) byDay.set(day, []);
      byDay.get(day).push(record);
    });
    const firstDay = new Date(year, monthIndex, 1).getDay();
    const offset = firstDay === 0 ? 6 : firstDay - 1;
    const daysInMonth = new Date(year, monthIndex + 1, 0).getDate();
    let html = `<div class="history-calendar-header"><button type="button" class="btn-secondary" data-history-month="-1">上一月</button><strong>${year} 年 ${monthIndex + 1} 月</strong><button type="button" class="btn-secondary" data-history-month="1">下一月</button></div>`;
    html += `<div class="history-calendar-weekdays">${['一', '二', '三', '四', '五', '六', '日'].map(day => `<span>${day}</span>`).join('')}</div><div class="history-calendar-grid">`;
    for (let i = 0; i < offset; i++) html += '<span class="history-calendar-cell is-empty"></span>';
    for (let day = 1; day <= daysInMonth; day++) {
      const dayItems = byDay.get(day) || [];
      html += `<button type="button" class="history-calendar-cell${dayItems.length ? ' has-completions' : ''}" data-history-day="${day}"><b>${day}</b>${dayItems.length ? `<small>${dayItems.length} 件</small>` : ''}</button>`;
    }
    html += '</div><div class="history-calendar-detail">點選有完成紀錄的日期查看任務。</div>';
    container.innerHTML = html;
    container.querySelectorAll('[data-history-month]').forEach(button => {
      button.addEventListener('click', () => {
        analyticsState.historyMonth = new Date(year, monthIndex + Number(button.dataset.historyMonth), 1);
        renderCompletedTaskHistory();
      });
    });
    container.querySelectorAll('[data-history-day]').forEach(button => {
      button.addEventListener('click', () => {
        const detail = container.querySelector('.history-calendar-detail');
        const dayItems = byDay.get(Number(button.dataset.historyDay)) || [];
        detail.innerHTML = '';
        if (dayItems.length) dayItems.forEach(record => detail.appendChild(createHistoryTaskRow(record)));
        else detail.textContent = '這天沒有完成任務。';
      });
    });
  }

  function renderAnalyticsOverview(sessions) {
    const totalSec = sessions.reduce((acc, s) => acc + (s.elapsedSeconds || 0), 0);
    const count = sessions.length;
    const avgSec = count > 0 ? Math.round(totalSec / count) : 0;
    const completedCount = sessions.filter(s => s.status === 'COMPLETED').length;
    const adjustedCount = count - completedCount;

    const elTotal = document.getElementById('kpiTotalTime');
    const elCount = document.getElementById('kpiSessionCount');
    const elAvg = document.getElementById('kpiAvgDuration');
    const elRatio = document.getElementById('kpiCompletionRatio');

    if (elTotal) elTotal.textContent = formatDurationZh(totalSec);
    if (elCount) elCount.textContent = `${count} 次`;
    if (elAvg) elAvg.textContent = formatDurationZh(avgSec);
    if (elRatio) elRatio.textContent = `${completedCount} / ${adjustedCount}`;

    // 每日趨勢長條圖
    const chartContainer = document.getElementById('analyticsTrendChartContainer');
    if (chartContainer) {
      chartContainer.innerHTML = '';
      if (sessions.length === 0) {
        chartContainer.innerHTML = '<div class="analytics-empty-hint" style="width:100%;">此區間內尚無專注資料</div>';
      } else {
        const dailyMap = {};
        sessions.forEach(s => {
          const d = new Date(s.startedAt || s.endedAt);
          const key = `${d.getMonth() + 1}/${d.getDate()}`;
          dailyMap[key] = (dailyMap[key] || 0) + (s.elapsedSeconds || 0);
        });

        const dayKeys = Object.keys(dailyMap);
        const maxDailySec = Math.max(...Object.values(dailyMap), 1);

        dayKeys.forEach(k => {
          const sec = dailyMap[k];
          const pct = Math.min(100, Math.max(10, Math.round((sec / maxDailySec) * 100)));
          const col = document.createElement('div');
          col.className = 'analytics-bar-col';
          col.title = `${k}: ${formatDurationZh(sec)}`;
          const track = document.createElement('div');
          track.className = 'analytics-bar-track';
          const fill = document.createElement('div');
          fill.className = 'analytics-bar-fill';
          fill.style.height = `${pct}%`;
          track.appendChild(fill);
          const dateSpan = document.createElement('span');
          dateSpan.className = 'analytics-bar-date';
          dateSpan.textContent = k;
          col.appendChild(track);
          col.appendChild(dateSpan);
          chartContainer.appendChild(col);
        });
      }
    }

    // 開工時段分佈
    const todList = document.getElementById('analyticsTodList');
    if (todList) {
      todList.innerHTML = '';
      const buckets = {
        '早晨 (06:00 - 12:00)': 0,
        '下午 (12:00 - 18:00)': 0,
        '晚間 (18:00 - 24:00)': 0,
        '深夜 (00:00 - 06:00)': 0
      };

      sessions.forEach(s => {
        const hour = new Date(s.startedAt || s.endedAt).getHours();
        if (hour >= 6 && hour < 12) buckets['早晨 (06:00 - 12:00)'] += (s.elapsedSeconds || 0);
        else if (hour >= 12 && hour < 18) buckets['下午 (12:00 - 18:00)'] += (s.elapsedSeconds || 0);
        else if (hour >= 18 && hour < 24) buckets['晚間 (18:00 - 24:00)'] += (s.elapsedSeconds || 0);
        else buckets['深夜 (00:00 - 06:00)'] += (s.elapsedSeconds || 0);
      });

      const maxTodSec = Math.max(...Object.values(buckets), 1);
      Object.keys(buckets).forEach(k => {
        const sec = buckets[k];
        const pct = Math.round((sec / maxTodSec) * 100);
        const row = document.createElement('div');
        row.className = 'analytics-bar-row';
        const infoDiv = document.createElement('div');
        infoDiv.className = 'analytics-bar-row-info';
        const labelSpan = document.createElement('span');
        labelSpan.className = 'analytics-bar-row-label';
        labelSpan.textContent = k;
        const valSpan = document.createElement('span');
        valSpan.className = 'analytics-bar-row-val';
        valSpan.textContent = formatDurationZh(sec);
        infoDiv.appendChild(labelSpan);
        infoDiv.appendChild(valSpan);
        const track = document.createElement('div');
        track.className = 'analytics-progress-track';
        const fill = document.createElement('div');
        fill.className = 'analytics-progress-fill';
        fill.style.width = `${pct}%`;
        track.appendChild(fill);
        row.appendChild(infoDiv);
        row.appendChild(track);
        todList.appendChild(row);
      });
    }
  }

  function renderAnalyticsIntent(sessions) {
    // 四象限
    const quadBars = document.getElementById('analyticsQuadrantBars');
    if (quadBars) {
      quadBars.innerHTML = '';
      const quadMap = {
        q2: { label: 'Q2 核心深耕 (重要 / 不緊急)', sec: 0, color: 'var(--accent-primary)' },
        q1: { label: 'Q1 緊急救火 (重要 / 緊急)', sec: 0, color: '#f87171' },
        q3: { label: 'Q3 突發瑣事 (不重要 / 緊急)', sec: 0, color: '#fbbf24' },
        q4: { label: 'Q4 閒置放鬆 (不重要 / 不緊急)', sec: 0, color: '#94a3b8' }
      };

      sessions.forEach(s => {
        const item = items.find(it => it.id === s.taskId);
        const qKey = (item && item.quadrant) ? item.quadrant.toLowerCase() : 'q2';
        if (quadMap[qKey]) {
          quadMap[qKey].sec += (s.elapsedSeconds || 0);
        } else {
          quadMap.q2.sec += (s.elapsedSeconds || 0);
        }
      });

      const maxQuadSec = Math.max(...Object.values(quadMap).map(q => q.sec), 1);
      Object.keys(quadMap).forEach(key => {
        const q = quadMap[key];
        const pct = Math.round((q.sec / maxQuadSec) * 100);
        const row = document.createElement('div');
        row.className = 'analytics-bar-row';
        const infoDiv = document.createElement('div');
        infoDiv.className = 'analytics-bar-row-info';
        const labelSpan = document.createElement('span');
        labelSpan.className = 'analytics-bar-row-label';
        labelSpan.style.color = q.color;
        labelSpan.textContent = q.label;
        const valSpan = document.createElement('span');
        valSpan.className = 'analytics-bar-row-val';
        valSpan.textContent = formatDurationZh(q.sec);
        infoDiv.appendChild(labelSpan);
        infoDiv.appendChild(valSpan);
        const track = document.createElement('div');
        track.className = 'analytics-progress-track';
        const fill = document.createElement('div');
        fill.className = 'analytics-progress-fill';
        fill.style.width = `${pct}%`;
        fill.style.background = q.color;
        track.appendChild(fill);
        row.appendChild(infoDiv);
        row.appendChild(track);
        quadBars.appendChild(row);
      });
    }

    // 任務類型
    const typeBars = document.getElementById('analyticsTypeBars');
    if (typeBars) {
      typeBars.innerHTML = '';
      const typeMap = {};
      (rules.taskTypes || []).forEach(t => {
        typeMap[t.id] = { name: t.name, sec: 0 };
      });
      typeMap['other'] = { name: '其他 / 未分類', sec: 0 };

      sessions.forEach(s => {
        const item = items.find(it => it.id === s.taskId);
        const typeId = item && item.typeId ? item.typeId : 'other';
        if (typeMap[typeId]) {
          typeMap[typeId].sec += (s.elapsedSeconds || 0);
        } else {
          typeMap['other'].sec += (s.elapsedSeconds || 0);
        }
      });

      const maxTypeSec = Math.max(...Object.values(typeMap).map(t => t.sec), 1);
      Object.keys(typeMap).forEach(k => {
        const t = typeMap[k];
        if (t.sec === 0 && k === 'other') return;
        const pct = Math.round((t.sec / maxTypeSec) * 100);
        const row = document.createElement('div');
        row.className = 'analytics-bar-row';
        const infoDiv = document.createElement('div');
        infoDiv.className = 'analytics-bar-row-info';
        const labelSpan = document.createElement('span');
        labelSpan.className = 'analytics-bar-row-label';
        labelSpan.textContent = t.name;
        const valSpan = document.createElement('span');
        valSpan.className = 'analytics-bar-row-val';
        valSpan.textContent = formatDurationZh(t.sec);
        infoDiv.appendChild(labelSpan);
        infoDiv.appendChild(valSpan);
        const track = document.createElement('div');
        track.className = 'analytics-progress-track';
        const fill = document.createElement('div');
        fill.className = 'analytics-progress-fill';
        fill.style.width = `${pct}%`;
        track.appendChild(fill);
        row.appendChild(infoDiv);
        row.appendChild(track);
        typeBars.appendChild(row);
      });
    }

    // 任務尺寸
    const sizeBars = document.getElementById('analyticsSizeBars');
    if (sizeBars) {
      sizeBars.innerHTML = '';
      const sizeMap = {
        micro: { name: '試水溫 (5-10m)', sec: 0, count: 0 },
        small: { name: '小任務 (15-30m)', sec: 0, count: 0 },
        medium: { name: '中任務 (1-2h)', sec: 0, count: 0 },
        large: { name: '大專案 (2h+)', sec: 0, count: 0 }
      };

      sessions.forEach(s => {
        const item = items.find(it => it.id === s.taskId);
        const sz = item && item.size ? item.size : 'micro';
        if (sizeMap[sz]) {
          sizeMap[sz].sec += (s.elapsedSeconds || 0);
          sizeMap[sz].count += 1;
        }
      });

      const maxSizeSec = Math.max(...Object.values(sizeMap).map(s => s.sec), 1);
      Object.keys(sizeMap).forEach(k => {
        const sz = sizeMap[k];
        const pct = Math.round((sz.sec / maxSizeSec) * 100);
        const row = document.createElement('div');
        row.className = 'analytics-bar-row';
        const infoDiv = document.createElement('div');
        infoDiv.className = 'analytics-bar-row-info';
        const labelSpan = document.createElement('span');
        labelSpan.className = 'analytics-bar-row-label';
        labelSpan.textContent = `${sz.name} (${sz.count} 次)`;
        const valSpan = document.createElement('span');
        valSpan.className = 'analytics-bar-row-val';
        valSpan.textContent = formatDurationZh(sz.sec);
        infoDiv.appendChild(labelSpan);
        infoDiv.appendChild(valSpan);
        const track = document.createElement('div');
        track.className = 'analytics-progress-track';
        const fill = document.createElement('div');
        fill.className = 'analytics-progress-fill';
        fill.style.width = `${pct}%`;
        track.appendChild(fill);
        row.appendChild(infoDiv);
        row.appendChild(track);
        sizeBars.appendChild(row);
      });
    }
  }

  function renderAnalyticsFriction(sessions) {
    const frictionBars = document.getElementById('analyticsFrictionBars');
    const reasons = {
      ABORTED_TOO_LARGE: { label: '任務過大需拆解', count: 0, color: '#38bdf8' },
      ABORTED_POSTPONE: { label: '狀態不佳先擱著', count: 0, color: '#fbbf24' },
      ABORTED_QUIT: { label: '純粹不想做了退場', count: 0, color: '#94a3b8' }
    };

    sessions.forEach(s => {
      if (reasons[s.status]) {
        reasons[s.status].count += 1;
      }
    });

    const totalAborts = Object.values(reasons).reduce((acc, r) => acc + r.count, 0);

    if (frictionBars) {
      frictionBars.innerHTML = '';
      if (totalAborts === 0) {
        frictionBars.innerHTML = '<div class="analytics-empty-hint">目前無中斷記錄，所有專注皆順暢完成。</div>';
      } else {
        Object.keys(reasons).forEach(k => {
          const r = reasons[k];
          const pct = Math.round((r.count / totalAborts) * 100);
          const row = document.createElement('div');
          row.className = 'analytics-bar-row';
          const infoDiv = document.createElement('div');
          infoDiv.className = 'analytics-bar-row-info';
          const labelSpan = document.createElement('span');
          labelSpan.className = 'analytics-bar-row-label';
          labelSpan.style.color = r.color;
          labelSpan.textContent = r.label;
          const valSpan = document.createElement('span');
          valSpan.className = 'analytics-bar-row-val';
          valSpan.textContent = `${r.count} 次 (${pct}%)`;
          infoDiv.appendChild(labelSpan);
          infoDiv.appendChild(valSpan);
          const track = document.createElement('div');
          track.className = 'analytics-progress-track';
          const fill = document.createElement('div');
          fill.className = 'analytics-progress-fill';
          fill.style.width = `${pct}%`;
          fill.style.background = r.color;
          track.appendChild(fill);
          row.appendChild(infoDiv);
          row.appendChild(track);
          frictionBars.appendChild(row);
        });
      }
    }

    // 智能溫和回饋
    const insightText = document.getElementById('analyticsInsightText');
    if (insightText) {
      if (sessions.length === 0) {
        insightText.textContent = '尚無足夠的專注樣本。開工一次即可在此處看見認知回饋。';
      } else if (totalAborts === 0) {
        insightText.textContent = '專注完成率極高（100%）！您的步調非常穩定，請繼續保持這份動能。';
      } else if (reasons.ABORTED_TOO_LARGE.count >= reasons.ABORTED_POSTPONE.count && reasons.ABORTED_TOO_LARGE.count >= reasons.ABORTED_QUIT.count) {
        const pct = Math.round((reasons.ABORTED_TOO_LARGE.count / totalAborts) * 100);
        insightText.textContent = `近期中斷有 ${pct}% 源自任務拆解不足。建議在入桌專注前，先為卡片新增 2-3 個試水溫的微小步驟，有助於降低啟動阻力。`;
      } else if (reasons.ABORTED_POSTPONE.count >= reasons.ABORTED_TOO_LARGE.count) {
        const pct = Math.round((reasons.ABORTED_POSTPONE.count / totalAborts) * 100);
        insightText.textContent = `近期中斷有 ${pct}% 源自身心能量告急。這段時間請容許自己放慢步調，優先安排低耗能任務，或給自己充足的睡眠與休息。`;
      } else {
        insightText.textContent = '每一次自覺性的退場都是健康的選擇，誠實認可已付出的工時，大腦隨時可以重新開始。';
      }
    }

    // 接關筆記
    const notesList = document.getElementById('analyticsNotesList');
    if (notesList) {
      notesList.innerHTML = '';
      const notesWithText = sessions.filter(s => s.note && s.note.trim());
      if (notesWithText.length === 0) {
        notesList.innerHTML = '<div class="analytics-empty-hint">尚無接關便籤紀錄（在專注中點擊暫停即可留下筆記）。</div>';
      } else {
        notesWithText.forEach(s => {
          const d = new Date(s.endedAt || s.startedAt);
          const timeStr = `${d.getMonth() + 1}/${d.getDate()} ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
          const item = document.createElement('div');
          item.className = 'analytics-note-item';
          const header = document.createElement('div');
          header.className = 'analytics-note-header';
          const taskSpan = document.createElement('span');
          taskSpan.className = 'analytics-note-task';
          taskSpan.textContent = s.taskText || '任務';
          const timeSpan = document.createElement('span');
          timeSpan.textContent = timeStr;
          header.appendChild(taskSpan);
          header.appendChild(timeSpan);
          const content = document.createElement('div');
          content.className = 'analytics-note-content';
          content.textContent = s.note || '';
          item.appendChild(header);
          item.appendChild(content);
          notesList.appendChild(item);
        });
      }
    }
  }

  function renderAnalyticsLogs(sessions) {
    const tbody = document.getElementById('analyticsSessionsTbody');
    const emptyHint = document.getElementById('analyticsEmptyLogs');
    const countEl = document.getElementById('analyticsLogsCount');

    if (countEl) countEl.textContent = `共 ${sessions.length} 筆紀錄`;

    if (!tbody) return;
    tbody.innerHTML = '';

    if (sessions.length === 0) {
      if (emptyHint) emptyHint.style.display = 'block';
      return;
    }

    if (emptyHint) emptyHint.style.display = 'none';

    sessions.forEach(s => {
      const d = new Date(s.startedAt || s.endedAt);
      const timeStr = `${d.getMonth() + 1}/${d.getDate()} ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
      const durStr = formatDurationZh(s.elapsedSeconds || 0);

      let statusPillClass = 'status-completed';
      let statusLabel = '完成';
      if (s.status === 'ABORTED_TOO_LARGE') {
        statusPillClass = 'status-too-large';
        statusLabel = '過大拆解';
      } else if (s.status === 'ABORTED_POSTPONE') {
        statusPillClass = 'status-postpone';
        statusLabel = '狀態延後';
      } else if (s.status === 'ABORTED_QUIT') {
        statusPillClass = 'status-quit';
        statusLabel = '退場';
      }

      const item = items.find(it => it.id === s.taskId);
      const quadInfo = item ? getQuadrantInfo(item) : null;
      const catLabel = quadInfo ? quadInfo.badge : '核心深耕';

      const tr = document.createElement('tr');
      const tdTime = document.createElement('td');
      tdTime.style.fontFamily = 'var(--font-mono)';
      tdTime.style.whiteSpace = 'nowrap';
      tdTime.textContent = timeStr;
      const tdTitle = document.createElement('td');
      tdTitle.style.fontWeight = '600';
      tdTitle.textContent = s.taskText || '未命名任務';
      const tdDur = document.createElement('td');
      tdDur.style.fontFamily = 'var(--font-mono)';
      tdDur.style.whiteSpace = 'nowrap';
      tdDur.textContent = durStr;
      const tdStatus = document.createElement('td');
      const statusPill = document.createElement('span');
      statusPill.className = `analytics-status-pill ${statusPillClass}`;
      statusPill.textContent = statusLabel;
      tdStatus.appendChild(statusPill);
      const tdCat = document.createElement('td');
      tdCat.style.fontSize = '0.75rem';
      tdCat.style.color = 'var(--meta-text)';
      tdCat.style.whiteSpace = 'nowrap';
      tdCat.textContent = catLabel;
      const tdAct = document.createElement('td');
      const btnDel = document.createElement('button');
      btnDel.type = 'button';
      btnDel.className = 'btn-session-delete';
      btnDel.textContent = '刪除';
      btnDel.addEventListener('click', () => {
        deleteFocusSession(s.id);
      });
      tdAct.appendChild(btnDel);

      tr.appendChild(tdTime);
      tr.appendChild(tdTitle);
      tr.appendChild(tdDur);
      tr.appendChild(tdStatus);
      tr.appendChild(tdCat);
      tr.appendChild(tdAct);
      tbody.appendChild(tr);
    });
  }

  function deleteFocusSession(sessionId) {
    const logs = getFocusSessions();
    const filtered = logs.filter(s => s.id !== sessionId);
    saveFocusSessions(filtered);
    renderAnalyticsDashboard();
    showToast('已刪除該筆專注紀錄');
  }

  function clearAllFocusSessions() {
    if (!confirm('確定要清空所有專注歷史紀錄嗎？此動作無法復原。')) return;
    localStorage.removeItem(STORAGE_KEY_FOCUS_SESSIONS);
    renderAnalyticsDashboard();
    showToast('已清空專注紀錄');
  }

  function exportFocusSessionsCsv() {
    const logs = getFocusSessions();
    if (logs.length === 0) {
      showToast('目前無任何專注紀錄可匯出');
      return;
    }
    const headers = ['ID', '任務名稱', '開始時間', '結束時間', '專注秒數', '專注分鐘', '結束狀態', '接關便籤'];
    const rows = logs.map(s => [
      `"${s.id || ''}"`,
      `"${(s.taskText || '').replace(/"/g, '""')}"`,
      `"${s.startedAt ? new Date(s.startedAt).toISOString() : ''}"`,
      `"${s.endedAt ? new Date(s.endedAt).toISOString() : ''}"`,
      s.elapsedSeconds || 0,
      s.elapsedMinutes || 0,
      `"${s.status || ''}"`,
      `"${(s.note || '').replace(/"/g, '""')}"`
    ]);

    const csvContent = '\uFEFF' + [headers.join(','), ...rows.map(r => r.join(','))].join('\r\n');
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `TaskDesk_Focus_Sessions_${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
    showToast('已匯出專注日誌 CSV');
  }

  function exportFocusSessionsJson() {
    const logs = getFocusSessions();
    if (logs.length === 0) {
      showToast('目前無任何專注紀錄可匯出');
      return;
    }
    const jsonStr = JSON.stringify(logs, null, 2);
    const blob = new Blob([jsonStr], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `TaskDesk_Focus_Sessions_${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
    showToast('已匯出專注日誌 JSON');
  }

  function sortWorkbenchItems(taskItems) {
    taskItems.sort((a, b) => {
      if (a.isNow && !b.isNow) return -1;
      if (b.isNow && !a.isNow) return 1;
      const orderA = typeof a.order === 'number' ? a.order : Number.MAX_SAFE_INTEGER;
      const orderB = typeof b.order === 'number' ? b.order : Number.MAX_SAFE_INTEGER;
      return orderA - orderB || (a.createdAt || 0) - (b.createdAt || 0);
    });
  }

  function enableWorkbenchDragSort(listEl, taskItems, bucket) {
    const draggedId = { value: null };
    taskItems.forEach(item => {
      const card = Array.from(listEl.querySelectorAll('[data-card-id]'))
        .find(candidate => candidate.dataset.cardId === item.id);
      if (!card) return;
      card.draggable = true;
      card.classList.add('is-sortable');
      card.addEventListener('dragstart', (event) => {
        draggedId.value = item.id;
        event.dataTransfer.effectAllowed = 'move';
        event.dataTransfer.setData('text/plain', item.id);
        card.classList.add('is-dragging');
      });
      card.addEventListener('dragend', () => {
        draggedId.value = null;
        card.classList.remove('is-dragging');
        listEl.querySelectorAll('.drag-over').forEach(el => el.classList.remove('drag-over'));
      });
      card.addEventListener('dragover', (event) => {
        if (!draggedId.value || draggedId.value === item.id) return;
        event.preventDefault();
        event.dataTransfer.dropEffect = 'move';
        card.classList.add('drag-over');
      });
      card.addEventListener('dragleave', () => card.classList.remove('drag-over'));
      card.addEventListener('drop', (event) => {
        event.preventDefault();
        event.stopPropagation();
        card.classList.remove('drag-over');
        const source = items.find(candidate => candidate.id === draggedId.value);
        const target = items.find(candidate => candidate.id === item.id);
        if (!source || source.isRoutine || !target || source.id === target.id) return;
        const ordered = items
          .filter(candidate => candidate.bucket === bucket && !candidate.parentId && !candidate.done)
          .sort((a, b) => {
            const aOrder = typeof a.order === 'number' ? a.order : Number.MAX_SAFE_INTEGER;
            const bOrder = typeof b.order === 'number' ? b.order : Number.MAX_SAFE_INTEGER;
            return aOrder - bOrder || (a.createdAt || 0) - (b.createdAt || 0);
          })
          .filter(candidate => candidate.id !== source.id);
        const targetIndex = ordered.findIndex(candidate => candidate.id === target.id);
        const insertIndex = event.clientY > card.getBoundingClientRect().top + card.offsetHeight / 2
          ? targetIndex + 1
          : targetIndex;
        ordered.splice(insertIndex, 0, source);
        ordered.forEach((candidate, index) => {
          candidate.order = index;
          candidate.updatedAt = Date.now();
        });
        saveItems();
        renderAll();
      });
    });
    listEl.addEventListener('dragover', (event) => {
      if (event.target.closest('.task-card')) return;
      event.preventDefault();
    });
    listEl.addEventListener('drop', (event) => {
      if (event.target.closest('.task-card')) return;
      event.preventDefault();
      const source = items.find(candidate => candidate.id === draggedId.value);
      if (!source || source.isRoutine) return;
      const ordered = items
        .filter(candidate => candidate.bucket === bucket && !candidate.parentId && !candidate.done && candidate.id !== source.id)
        .sort((a, b) => (a.order ?? Number.MAX_SAFE_INTEGER) - (b.order ?? Number.MAX_SAFE_INTEGER));
      ordered.push(source);
      ordered.forEach((candidate, index) => {
        candidate.order = index;
        candidate.updatedAt = Date.now();
      });
      saveItems();
      renderAll();
    });
  }

  // --- 畫面渲染 ---
  function renderAll() {
    // App 若一路開著跨過午夜／週一，也要在下一次畫面更新時結算，而不只在啟動時處理。
    checkAndResetRoutines();
    renderFocusLockBanner();
    renderWeekCounter();
    renderWorkbenchCounters();
    renderAmbientSuggestion();
    checkAndRenderHabitBubble();
    renderResumeTaskBar();
    renderToday();
    renderWeek();
    updateDockBadges();
    const overlay = document.getElementById('drawerOverlay');
    if (overlay && overlay.style.display !== 'none') {
      renderDrawerContent();
    }
  }

  function renderWeekCounter() {
    const el = document.getElementById('weekCompletedText');
    if (el) {
      el.textContent = `本週已完成 ${getWeekCompletedCount()} 件`;
    }
  }

  // 渲染卡片共用函式
  function createCardElement(item, bucketContext) {
    const card = document.createElement('div');
    const hasActiveFocus = settings.focusLockEnabled && items.some(it => it.isNow && !it.done);
    const isMuted = hasActiveFocus && !item.isNow;
    card.className = `task-card ${item.isNow ? 'is-now' : ''} ${isMuted ? 'is-muted-by-focus' : ''}`;
    card.dataset.cardId = item.id;

    // 取得類型與資訊
    const typeObj = getTypeById(item.typeId);
    const subtasks = getSubtasks(item.id);
    const isAnalyzing = analyzingItemIds.has(item.id);

    // 卡片主行（核取方塊 + 文字）
    const mainRow = document.createElement('div');
    mainRow.className = 'card-main-row';

    const check = document.createElement('input');
    check.type = 'checkbox';
    check.className = 'card-check';
    check.checked = !!item.done;
    check.title = '標記完成';
    check.addEventListener('change', (e) => {
      toggleItemDone(item.id, e.target.checked);
    });

    const body = document.createElement('div');
    body.className = 'card-body';

    const textEl = document.createElement('div');
    textEl.className = 'card-text';
    textEl.textContent = item.text;

    // 點擊文字可就地編輯
    textEl.addEventListener('dblclick', () => {
      const newText = prompt('修改任務內容：', item.text);
      if (newText !== null && newText.trim()) {
        item.text = newText.trim();
        item.updatedAt = Date.now();
        saveItems();
        renderAll();
      }
    });

    // 標籤列 (類型 Chip, 現在 Badge, AI 協助 Badge, 子任務進度)
    const metaRow = document.createElement('div');
    metaRow.className = 'card-meta-row';

    // 現在標籤
    if (item.isNow) {
      const nowChip = document.createElement('span');
      nowChip.className = 'chip chip-now';
      nowChip.textContent = '● 現在做這個';
      metaRow.appendChild(nowChip);
    }

    // 類型 Chip
    const typeChip = document.createElement('span');
    typeChip.className = `chip ${isAnalyzing ? 'chip-guessing' : ''}`;
    typeChip.textContent = isAnalyzing ? '分析中…' : (typeObj ? typeObj.name : '未分類');
    typeChip.title = '點擊更換任務類型';
    typeChip.addEventListener('click', (e) => {
      e.stopPropagation();
      openTypePicker(item.id, typeChip);
    });
    metaRow.appendChild(typeChip);

    // 尺寸 Chip
    const itemSize = item.size || guessSize(item.text, item.typeId);
    const sizeChip = document.createElement('span');
    sizeChip.className = `chip chip-size chip-size-${itemSize}`;
    const sizeLabelMap = {
      micro: '試水溫 5-10m',
      small: '小 15-30m',
      medium: '中 1-2h',
      large: '大 2h+'
    };
    sizeChip.textContent = sizeLabelMap[itemSize] || '試水溫 5-10m';
    sizeChip.title = '點擊變更任務大小與耗時預估';
    sizeChip.addEventListener('click', (e) => {
      e.stopPropagation();
      openSizePicker(item.id, sizeChip);
    });
    metaRow.appendChild(sizeChip);

    // 每日習慣 Chip
    if (item.isRoutine) {
      const routineChip = document.createElement('span');
      routineChip.className = 'chip chip-routine';
      routineChip.textContent = '每日習慣';
      routineChip.title = '點擊開啟每日習慣庫設定與調整時機';
      routineChip.addEventListener('click', (e) => {
        e.stopPropagation();
        openRoutinesModal();
      });
      metaRow.appendChild(routineChip);
    }

    // 低刺激時間狀態標籤（平衡隱形死線與防止遺忘，採單色低對比呈現）
    if (item.deadline) {
      const now = new Date();
      now.setHours(0, 0, 0, 0);
      const dlDate = new Date(item.deadline + 'T00:00:00');
      const diffDays = Math.round((dlDate - now) / (1000 * 60 * 60 * 24));
      const dlChip = document.createElement('span');
      dlChip.className = 'chip chip-deadline-risk';
      const monthDayStr = item.deadline.substring(5).replace('-', '/');
      if (diffDays < 0) {
        dlChip.textContent = `逾期 · ${monthDayStr}`;
        dlChip.classList.add('risk-overdue');
      } else if (diffDays === 0) {
        dlChip.textContent = `今天截止`;
        dlChip.classList.add('risk-today');
      } else if (diffDays === 1) {
        dlChip.textContent = `明天截止`;
        dlChip.classList.add('risk-near');
      } else if (diffDays <= 7) {
        dlChip.textContent = `本週 · ${monthDayStr}`;
        dlChip.classList.add('risk-week');
      } else {
        dlChip.textContent = `${monthDayStr}`;
        dlChip.classList.add('risk-far');
      }
      metaRow.appendChild(dlChip);
    }

    // AI 協助中性標籤
    if (typeObj && typeObj.aiAssist) {
      const aiChip = document.createElement('span');
      aiChip.className = 'chip chip-ai-assist';
      aiChip.textContent = '可用 AI 協助';
      metaRow.appendChild(aiChip);
    }

    // 子任務進度
    if (subtasks.length > 0) {
      const doneSubs = subtasks.filter(s => s.done).length;
      const progressChip = document.createElement('span');
      progressChip.className = 'chip chip-progress';
      progressChip.textContent = `${doneSubs}/${subtasks.length}`;
      metaRow.appendChild(progressChip);
    }

    body.appendChild(textEl);
    body.appendChild(metaRow);
    mainRow.appendChild(check);
    mainRow.appendChild(body);
    card.appendChild(mainRow);

    // 子任務展開區塊
    const subtasksContainer = document.createElement('div');
    subtasksContainer.className = 'subtasks-container';

    subtasks.forEach(sub => {
      const subItemEl = document.createElement('div');
      subItemEl.className = `subtask-item ${sub.done ? 'is-done' : ''}`;

      const subCheck = document.createElement('input');
      subCheck.type = 'checkbox';
      subCheck.className = 'subtask-check';
      subCheck.checked = !!sub.done;
      subCheck.addEventListener('change', (e) => {
        toggleItemDone(sub.id, e.target.checked);
      });

      const subTextEl = document.createElement('span');
      subTextEl.className = 'subtask-text';
      subTextEl.textContent = sub.text;

      const delSubBtn = document.createElement('button');
      delSubBtn.className = 'btn-delete-subtask';
      delSubBtn.innerHTML = '&times;';
      delSubBtn.title = '刪除子任務';
      delSubBtn.addEventListener('click', () => {
        deleteItem(sub.id);
      });

      subItemEl.appendChild(subCheck);
      subItemEl.appendChild(subTextEl);
      const editSubBtn = document.createElement('button');
      editSubBtn.className = 'btn-edit-subtask';
      editSubBtn.type = 'button';
      editSubBtn.textContent = '...';
      editSubBtn.title = '編輯子任務名稱與耗時';
      editSubBtn.addEventListener('click', (event) => {
        event.stopPropagation();
        openItemPropertiesModal(sub.id);
      });
      subItemEl.appendChild(editSubBtn);
      subItemEl.appendChild(delSubBtn);
      subtasksContainer.appendChild(subItemEl);
    });

    // 新增子任務輸入列
    const addSubForm = document.createElement('div');
    addSubForm.className = 'add-subtask-form';
    const subInput = document.createElement('input');
    subInput.type = 'text';
    subInput.className = 'add-subtask-input';
    subInput.placeholder = '+ 新增子步驟...';
    subInput.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        addSubtask(item.id, subInput.value);
        subInput.value = '';
      }
    });

    const btnSubAdd = document.createElement('button');
    btnSubAdd.className = 'btn-add-subtask';
    btnSubAdd.textContent = '新增';
    btnSubAdd.addEventListener('click', () => {
      addSubtask(item.id, subInput.value);
      subInput.value = '';
    });

    addSubForm.appendChild(subInput);
    addSubForm.appendChild(btnSubAdd);
    subtasksContainer.appendChild(addSubForm);
    card.appendChild(subtasksContainer);

    // 卡片底行操作按鈕
    const actionsRow = document.createElement('div');
    actionsRow.className = 'card-actions-row';

    const triageBtns = document.createElement('div');
    triageBtns.className = 'card-triage-btns';

    if (bucketContext === 'inbox') {
      const btnToToday = document.createElement('button');
      btnToToday.className = 'btn-triage';
      btnToToday.textContent = '今日';
      btnToToday.addEventListener('click', () => moveItemBucket(item.id, 'today'));
      triageBtns.appendChild(btnToToday);

      const btnToWeek = document.createElement('button');
      btnToWeek.className = 'btn-triage';
      btnToWeek.textContent = '這週';
      btnToWeek.addEventListener('click', () => moveItemBucket(item.id, 'week'));
      triageBtns.appendChild(btnToWeek);

      const btnToKeep = document.createElement('button');
      btnToKeep.className = 'btn-triage';
      btnToKeep.textContent = '保溫';
      btnToKeep.addEventListener('click', () => moveItemBucket(item.id, 'keep'));
      triageBtns.appendChild(btnToKeep);

      const btnToRelease = document.createElement('button');
      btnToRelease.className = 'btn-triage';
      btnToRelease.textContent = '放生';
      btnToRelease.addEventListener('click', () => moveItemBucket(item.id, 'release'));
      triageBtns.appendChild(btnToRelease);
    } else if (bucketContext === 'today') {
      const btnDirectDone = document.createElement('button');
      btnDirectDone.type = 'button';
      btnDirectDone.className = 'btn-triage btn-direct-done';
      btnDirectDone.textContent = '直接完成';
      btnDirectDone.title = '不啟動專注，直接記錄為完成';
      btnDirectDone.addEventListener('click', () => toggleItemDone(item.id, true));
      triageBtns.appendChild(btnDirectDone);

      // 「現在」切換按鈕
      const btnNow = document.createElement('button');
      btnNow.className = `btn-now-toggle ${item.isNow ? 'is-active' : ''}`;
      btnNow.textContent = item.isNow ? '專注中' : '現在做';
      btnNow.title = item.isNow ? '取消當前專注' : '設為當前專注事項';
      btnNow.addEventListener('click', () => toggleItemNow(item.id));
      triageBtns.appendChild(btnNow);

      const btnToWeek = document.createElement('button');
      btnToWeek.className = 'btn-triage';
      btnToWeek.textContent = '這週';
      btnToWeek.title = '移至這週工作桌';
      btnToWeek.addEventListener('click', () => moveItemBucket(item.id, 'week'));
      triageBtns.appendChild(btnToWeek);

      const btnToKeep = document.createElement('button');
      btnToKeep.className = 'btn-triage';
      btnToKeep.textContent = '保溫';
      btnToKeep.title = '移至保溫抽屜';
      btnToKeep.addEventListener('click', () => moveItemBucket(item.id, 'keep'));
      triageBtns.appendChild(btnToKeep);

      const btnToRelease = document.createElement('button');
      btnToRelease.className = 'btn-triage';
      btnToRelease.textContent = '放生';
      btnToRelease.title = '移至放生抽屜';
      btnToRelease.addEventListener('click', () => moveItemBucket(item.id, 'release'));
      triageBtns.appendChild(btnToRelease);

      const btnToInbox = document.createElement('button');
      btnToInbox.className = 'btn-triage';
      btnToInbox.textContent = '收集箱';
      btnToInbox.title = '退回收集箱抽屜';
      btnToInbox.addEventListener('click', () => moveItemBucket(item.id, 'inbox'));
      triageBtns.appendChild(btnToInbox);
    } else if (bucketContext === 'week') {
      // 「現在」切換按鈕
      const btnNow = document.createElement('button');
      btnNow.className = `btn-now-toggle ${item.isNow ? 'is-active' : ''}`;
      btnNow.textContent = item.isNow ? '專注中' : '現在做';
      btnNow.title = item.isNow ? '取消當前專注' : '設為當前專注事項';
      btnNow.addEventListener('click', () => toggleItemNow(item.id));
      triageBtns.appendChild(btnNow);

      const btnToToday = document.createElement('button');
      btnToToday.className = 'btn-triage';
      btnToToday.textContent = '今日';
      btnToToday.title = '移至今日工作桌';
      btnToToday.addEventListener('click', () => moveItemBucket(item.id, 'today'));
      triageBtns.appendChild(btnToToday);

      const btnToKeep = document.createElement('button');
      btnToKeep.className = 'btn-triage';
      btnToKeep.textContent = '保溫';
      btnToKeep.title = '移至保溫抽屜';
      btnToKeep.addEventListener('click', () => moveItemBucket(item.id, 'keep'));
      triageBtns.appendChild(btnToKeep);

      const btnToRelease = document.createElement('button');
      btnToRelease.className = 'btn-triage';
      btnToRelease.textContent = '放生';
      btnToRelease.title = '移至放生抽屜';
      btnToRelease.addEventListener('click', () => moveItemBucket(item.id, 'release'));
      triageBtns.appendChild(btnToRelease);

      const btnToInbox = document.createElement('button');
      btnToInbox.className = 'btn-triage';
      btnToInbox.textContent = '收集箱';
      btnToInbox.title = '退回收集箱抽屜';
      btnToInbox.addEventListener('click', () => moveItemBucket(item.id, 'inbox'));
      triageBtns.appendChild(btnToInbox);
    } else if (bucketContext === 'keep') {
      const btnToToday = document.createElement('button');
      btnToToday.className = 'btn-triage';
      btnToToday.textContent = '今日';
      btnToToday.title = '移至今日工作桌';
      btnToToday.addEventListener('click', () => moveItemBucket(item.id, 'today'));
      triageBtns.appendChild(btnToToday);

      const btnToWeek = document.createElement('button');
      btnToWeek.className = 'btn-triage';
      btnToWeek.textContent = '這週';
      btnToWeek.title = '移至這週工作桌';
      btnToWeek.addEventListener('click', () => moveItemBucket(item.id, 'week'));
      triageBtns.appendChild(btnToWeek);

      const btnToRelease = document.createElement('button');
      btnToRelease.className = 'btn-triage';
      btnToRelease.textContent = '放生';
      btnToRelease.title = '移至放生抽屜';
      btnToRelease.addEventListener('click', () => moveItemBucket(item.id, 'release'));
      triageBtns.appendChild(btnToRelease);

      const btnToInbox = document.createElement('button');
      btnToInbox.className = 'btn-triage';
      btnToInbox.textContent = '收集箱';
      btnToInbox.title = '退回收集箱抽屜';
      btnToInbox.addEventListener('click', () => moveItemBucket(item.id, 'inbox'));
      triageBtns.appendChild(btnToInbox);
    } else if (bucketContext === 'release') {
      const btnToToday = document.createElement('button');
      btnToToday.className = 'btn-triage';
      btnToToday.textContent = '今日';
      btnToToday.title = '移至今日工作桌';
      btnToToday.addEventListener('click', () => moveItemBucket(item.id, 'today'));
      triageBtns.appendChild(btnToToday);

      const btnToWeek = document.createElement('button');
      btnToWeek.className = 'btn-triage';
      btnToWeek.textContent = '這週';
      btnToWeek.title = '移至這週工作桌';
      btnToWeek.addEventListener('click', () => moveItemBucket(item.id, 'week'));
      triageBtns.appendChild(btnToWeek);

      const btnToKeep = document.createElement('button');
      btnToKeep.className = 'btn-triage';
      btnToKeep.textContent = '保溫';
      btnToKeep.title = '移至保溫抽屜';
      btnToKeep.addEventListener('click', () => moveItemBucket(item.id, 'keep'));
      triageBtns.appendChild(btnToKeep);

      const btnToInbox = document.createElement('button');
      btnToInbox.className = 'btn-triage';
      btnToInbox.textContent = '收集箱';
      btnToInbox.title = '退回收集箱抽屜';
      btnToInbox.addEventListener('click', () => moveItemBucket(item.id, 'inbox'));
      triageBtns.appendChild(btnToInbox);
    }

    const rightActions = document.createElement('div');
    rightActions.className = 'card-right-actions';

    const btnMore = document.createElement('button');
    btnMore.type = 'button';
    btnMore.className = 'btn-card-more';
    btnMore.textContent = '···';
    btnMore.title = '更多屬性設定（死線、每日習慣、任務預估）';
    btnMore.addEventListener('click', (e) => {
      e.stopPropagation();
      openItemPropertiesModal(item.id);
    });

    const btnDelete = document.createElement('button');
    btnDelete.className = 'btn-delete-card';
    btnDelete.textContent = '刪除';
    btnDelete.addEventListener('click', () => {
      deleteItem(item.id);
    });

    rightActions.appendChild(btnMore);
    rightActions.appendChild(btnDelete);

    actionsRow.appendChild(triageBtns);
    actionsRow.appendChild(rightActions);
    card.appendChild(actionsRow);

    return card;
  }

  // 渲染工作桌頁籤計數
  function renderWorkbenchCounters() {
    const todayTabBadge = document.getElementById('todayTabBadge');
    const weekTabBadge = document.getElementById('weekTabBadge');

    const todayCount = items.filter(it => it.bucket === 'today' && !it.parentId && !it.done).length;
    const weekCount = items.filter(it => it.bucket === 'week' && !it.parentId && !it.done).length;

    if (todayTabBadge) todayTabBadge.textContent = todayCount;
    if (weekTabBadge) weekTabBadge.textContent = weekCount;
  }

  // 渲染「今日」清單
  function renderToday() {
    const listEl = document.getElementById('todayCardList');
    const badgeEl = document.getElementById('todayCountBadge');
    const noticeEl = document.getElementById('todayLimitNotice');
    if (!listEl) return;

    listEl.innerHTML = '';
    const todayItems = items.filter(it => it.bucket === 'today' && !it.parentId && !it.done);

    // 排序：保留使用者拖曳順序，當前專注仍固定在最上方
    sortWorkbenchItems(todayItems);

    const smallCount = todayItems.filter(it => ['small', 'micro'].includes(it.size || guessSize(it.text, it.typeId))).length;

    if (badgeEl) {
      badgeEl.textContent = `小/微型 ${smallCount} / ${settings.todaySmallLimit} · 總計 ${todayItems.length} 件`;
    }

    if (noticeEl) {
      if (smallCount >= settings.todaySmallLimit) {
        noticeEl.textContent = `今日小任務配額已滿 (${smallCount}/${settings.todaySmallLimit})，中大型推進任務仍可放入`;
        noticeEl.style.color = 'var(--accent-primary)';
      } else {
        noticeEl.textContent = `小/微型配額 ${settings.todaySmallLimit} 件 · 總計 ${todayItems.length} 件`;
        noticeEl.style.color = '';
      }
    }

    if (todayItems.length === 0) {
      const inboxItemsCount = items.filter(it => (!it.drawer || it.drawer === 'inbox') && !it.bucket && !it.done).length;
      const emptyWrap = document.createElement('div');
      emptyWrap.className = 'workbench-empty-guide';
      emptyWrap.style.cssText = 'padding: 24px 16px; text-align: center; border: 1px dashed var(--border-light); border-radius: 8px; margin: 8px 0; background: rgba(255,255,255,0.01);';

      const neutralDiv = document.createElement('div');
      neutralDiv.className = 'empty-neutral';
      neutralDiv.style.cssText = 'margin-bottom: 12px; color: var(--text-muted); font-size: 0.88rem;';
      neutralDiv.textContent = '今日工作桌目前空空如也。';
      const neutralSub = document.createElement('span');
      neutralSub.style.cssText = 'display: block; font-size: 0.78rem; color: var(--meta-text); margin-top: 4px;';
      neutralSub.textContent = '先將想法倒入收集箱，再挑選 1~3 件放上工作桌。';
      neutralDiv.appendChild(neutralSub);

      const btnGuide = document.createElement('button');
      btnGuide.type = 'button';
      btnGuide.className = 'btn-guide-open-inbox btn-secondary';
      btnGuide.style.cssText = 'margin: 0 auto; display: inline-flex; align-items: center; gap: 6px; padding: 7px 16px; font-size: 0.84rem; border-color: var(--border-light); cursor: pointer;';
      btnGuide.textContent = `打開收集箱挑選任務 ${inboxItemsCount > 0 ? `(${inboxItemsCount})` : ''}`.trim();
      btnGuide.addEventListener('click', () => openDrawer('inbox'));

      emptyWrap.appendChild(neutralDiv);
      emptyWrap.appendChild(btnGuide);
      listEl.appendChild(emptyWrap);
      return;
    }

    todayItems.forEach(item => {
      listEl.appendChild(createCardElement(item, 'today'));
    });
    enableWorkbenchDragSort(listEl, todayItems, 'today');
  }

  // 渲染「這週」清單
  function renderWeek() {
    const listEl = document.getElementById('weekCardList');
    const badgeEl = document.getElementById('weekCountBadge');
    const noticeEl = document.getElementById('weekLimitNotice');
    if (!listEl) return;

    listEl.innerHTML = '';
    const weekItems = items.filter(it => it.bucket === 'week' && !it.parentId && !it.done);

    // 排序：保留使用者拖曳順序，當前專注仍固定在最上方
    sortWorkbenchItems(weekItems);

    const medLargeCount = weekItems.filter(it => {
      const s = it.size || guessSize(it.text, it.typeId);
      return s === 'medium' || s === 'large';
    }).length;

    if (badgeEl) {
      badgeEl.textContent = `中/大型 ${medLargeCount} / ${settings.weekMediumLargeLimit} · 總計 ${weekItems.length} 件`;
    }

    if (noticeEl) {
      if (medLargeCount >= settings.weekMediumLargeLimit) {
        noticeEl.textContent = `本週中大任務配額已滿 (${medLargeCount}/${settings.weekMediumLargeLimit})，小型任務仍可放入`;
        noticeEl.style.color = 'var(--accent-primary)';
      } else {
        noticeEl.textContent = `中/大型配額 ${settings.weekMediumLargeLimit} 件 · 總計 ${weekItems.length} 件`;
        noticeEl.style.color = '';
      }
    }

    if (weekItems.length === 0) {
      const inboxItemsCount = items.filter(it => (!it.drawer || it.drawer === 'inbox') && !it.bucket && !it.done).length;
      const emptyWrap = document.createElement('div');
      emptyWrap.className = 'workbench-empty-guide';
      emptyWrap.style.cssText = 'padding: 24px 16px; text-align: center; border: 1px dashed var(--border-light); border-radius: 8px; margin: 8px 0; background: rgba(255,255,255,0.01);';

      const neutralDiv = document.createElement('div');
      neutralDiv.className = 'empty-neutral';
      neutralDiv.style.cssText = 'margin-bottom: 12px; color: var(--text-muted); font-size: 0.88rem;';
      neutralDiv.textContent = '這週工作桌目前沒有項目。';
      const neutralSub = document.createElement('span');
      neutralSub.style.cssText = 'display: block; font-size: 0.78rem; color: var(--meta-text); margin-top: 4px;';
      neutralSub.textContent = '可拉開收集箱挑選中長期或核心推進事項。';
      neutralDiv.appendChild(neutralSub);

      const btnGuide = document.createElement('button');
      btnGuide.type = 'button';
      btnGuide.className = 'btn-guide-open-inbox btn-secondary';
      btnGuide.style.cssText = 'margin: 0 auto; display: inline-flex; align-items: center; gap: 6px; padding: 7px 16px; font-size: 0.84rem; border-color: var(--border-light); cursor: pointer;';
      btnGuide.textContent = `打開收集箱挑選任務 ${inboxItemsCount > 0 ? `(${inboxItemsCount})` : ''}`.trim();
      btnGuide.addEventListener('click', () => openDrawer('inbox'));

      emptyWrap.appendChild(neutralDiv);
      emptyWrap.appendChild(btnGuide);
      listEl.appendChild(emptyWrap);
      return;
    }

    weekItems.forEach(item => {
      listEl.appendChild(createCardElement(item, 'week'));
    });
    enableWorkbenchDragSort(listEl, weekItems, 'week');
  }

  // --- 工作桌抽屜系統 (Desk Drawers: 收集箱 / 保溫 / 放生 / 歷史檔案) ---
  let currentDrawer = 'inbox'; // 'inbox' | 'keep' | 'release' | 'history'

  function openDrawer(drawerName) {
    if (document.body.classList.contains('body-focus-active')) {
      showToast('專注進行中：請先完成當前任務或解除鎖定再開啟抽屜');
      return;
    }
    const validDrawers = ['inbox', 'keep', 'release', 'history'];
    currentDrawer = (drawerName && validDrawers.includes(drawerName)) ? drawerName : 'inbox';
    const overlay = document.getElementById('drawerOverlay');
    const panel = document.getElementById('drawerPanel');
    if (!overlay || !panel) return;

    overlay.style.display = 'flex';
    requestAnimationFrame(() => {
      overlay.classList.add('is-open');
      panel.classList.add('is-open');
    });

    switchDrawerTab(currentDrawer);
  }

  function closeDrawer() {
    const overlay = document.getElementById('drawerOverlay');
    const panel = document.getElementById('drawerPanel');
    if (!overlay || !panel) return;

    overlay.classList.remove('is-open');
    panel.classList.remove('is-open');
    setTimeout(() => {
      overlay.style.display = 'none';
    }, 280);
  }

  function switchDrawerTab(drawerName) {
    currentDrawer = drawerName;

    const drawerKeys = ['inbox', 'keep', 'release', 'history'];
    drawerKeys.forEach(d => {
      const tab = document.getElementById(`drawerTab${d.charAt(0).toUpperCase() + d.slice(1)}`);
      if (tab) {
        if (d === drawerName) {
          tab.classList.add('active');
        } else {
          tab.classList.remove('active');
        }
      }
    });

    const hintEl = document.getElementById('drawerHintText');
    const toolsEl = document.getElementById('drawerHistoryTools');
    const hints = {
      inbox: '新想法緩衝區・可將任務挑選移至今日或本週工作桌',
      keep: '常規維持項目・只求維持不退化，不強求大幅進步',
      release: '放生清單・有興趣但目前精力暫時放下的項目',
      history: '歷史檔案庫・已完成任務永久封存於此，可隨時復原或匯出'
    };
    if (hintEl) hintEl.textContent = hints[drawerName] || '';
    if (toolsEl) toolsEl.style.display = (drawerName === 'history') ? 'flex' : 'none';

    renderDrawerContent();
  }

  function renderDrawerContent() {
    const listEl = document.getElementById('drawerCardList');
    if (!listEl) return;
    listEl.innerHTML = '';

    if (currentDrawer === 'inbox') {
      const inboxItems = items.filter(it => it.bucket === 'inbox' && !it.parentId && !it.done);
      if (inboxItems.length === 0) {
        const empty = document.createElement('div');
        empty.className = 'empty-neutral';
        empty.textContent = '收集箱抽屜目前是空的。用上方輸入框記錄想法，會自動收納至此。';
        listEl.appendChild(empty);
      } else {
        inboxItems.forEach(it => listEl.appendChild(createCardElement(it, 'inbox')));
      }
    } else if (currentDrawer === 'keep') {
      const keepItems = items.filter(it => it.bucket === 'keep' && !it.parentId && !it.done);
      if (keepItems.length === 0) {
        const empty = document.createElement('div');
        empty.className = 'empty-neutral';
        empty.textContent = '保溫抽屜目前是空的。可將維持型事項移至此抽屜。';
        listEl.appendChild(empty);
      } else {
        keepItems.forEach(it => listEl.appendChild(createCardElement(it, 'keep')));
      }
    } else if (currentDrawer === 'release') {
      const releaseItems = items.filter(it => it.bucket === 'release' && !it.parentId && !it.done);
      if (releaseItems.length === 0) {
        const empty = document.createElement('div');
        empty.className = 'empty-neutral';
        empty.textContent = '放生抽屜目前是空的。暫時沒空執行的低優先事項可收納於此。';
        listEl.appendChild(empty);
      } else {
        releaseItems.forEach(it => listEl.appendChild(createCardElement(it, 'release')));
      }
    } else if (currentDrawer === 'history') {
      const doneItems = getCompletedRootTasks();
      doneItems.sort((a, b) => (b.doneAt || b.updatedAt || 0) - (a.doneAt || a.updatedAt || 0));
      if (doneItems.length === 0) {
        const empty = document.createElement('div');
        empty.className = 'empty-neutral';
        empty.textContent = '歷史檔案抽屜目前是空的。當在工作桌勾選完成任務時，會自動歸檔於此。';
        listEl.appendChild(empty);
      } else {
        doneItems.forEach(it => listEl.appendChild(createHistoryCardElement(it)));
      }
    }
  }

  function updateDockBadges() {
    const inboxCount = items.filter(it => it.bucket === 'inbox' && !it.parentId && !it.done).length;
    const keepCount = items.filter(it => it.bucket === 'keep' && !it.parentId && !it.done).length;
    const releaseCount = items.filter(it => it.bucket === 'release' && !it.parentId && !it.done).length;
    const historyCount = getCompletedRootTasks().length;

    const dInbox = document.getElementById('dockBadgeInbox');
    const dKeep = document.getElementById('dockBadgeKeep');
    const dRelease = document.getElementById('dockBadgeRelease');
    const dHist = document.getElementById('dockBadgeHistory');
    if (dInbox) dInbox.textContent = inboxCount;
    if (dKeep) dKeep.textContent = keepCount;
    if (dRelease) dRelease.textContent = releaseCount;
    if (dHist) dHist.textContent = historyCount;

    const tInbox = document.getElementById('drawerBadgeInbox');
    const tKeep = document.getElementById('drawerBadgeKeep');
    const tRelease = document.getElementById('drawerBadgeRelease');
    const tHist = document.getElementById('drawerBadgeHistory');
    if (tInbox) tInbox.textContent = inboxCount;
    if (tKeep) tKeep.textContent = keepCount;
    if (tRelease) tRelease.textContent = releaseCount;
    if (tHist) tHist.textContent = historyCount;
  }

  // --- 類型選擇下拉清單 (全域浮動層，脫離卡片與資料夾層疊限制) ---
  function openTypePicker(itemId, targetEl) {
    // 關閉既有的選單
    const existing = document.querySelector('.type-picker-menu');
    if (existing) existing.remove();

    const menu = document.createElement('div');
    menu.className = 'type-picker-menu';

    const item = items.find(it => it.id === itemId);
    const currentTypeId = item ? item.typeId : null;

    // 未分類選項
    const unclassifiedOpt = document.createElement('div');
    unclassifiedOpt.className = `type-picker-item ${!currentTypeId ? 'active' : ''}`;
    unclassifiedOpt.textContent = '未分類 (無)';
    unclassifiedOpt.addEventListener('click', () => {
      updateItemType(itemId, null);
      menu.remove();
    });
    menu.appendChild(unclassifiedOpt);

    // rules 中的所有類型
    rules.taskTypes.forEach(t => {
      const opt = document.createElement('div');
      opt.className = `type-picker-item ${currentTypeId === t.id ? 'active' : ''}`;
      opt.textContent = t.name;
      opt.addEventListener('click', () => {
        updateItemType(itemId, t.id);
        menu.remove();
      });
      menu.appendChild(opt);
    });

    // 掛載至 body，避開任何 card 或 accordion 的 backdrop-filter 堆疊上下文阻擋
    document.body.appendChild(menu);

    const rect = targetEl.getBoundingClientRect();
    const menuWidth = 200;
    const menuHeight = menu.offsetHeight || 260;

    let top = rect.bottom + 4;
    let left = rect.left;

    // 若下方空間不足（例如卡片靠近畫面底部），自動向上展開避開重疊
    if (top + menuHeight > window.innerHeight - 10) {
      top = Math.max(10, rect.top - menuHeight - 4);
    }

    // 靠右邊界防溢出
    if (left + menuWidth > window.innerWidth - 10) {
      left = Math.max(10, window.innerWidth - menuWidth - 10);
    }

    menu.style.top = `${top}px`;
    menu.style.left = `${left}px`;

    const closeHandler = (e) => {
      if (!menu.contains(e.target) && e.target !== targetEl) {
        menu.remove();
        document.removeEventListener('click', closeHandler);
        window.removeEventListener('scroll', closeHandler, true);
        window.removeEventListener('resize', closeHandler);
      }
    };
    setTimeout(() => {
      document.addEventListener('click', closeHandler);
      window.addEventListener('scroll', closeHandler, true);
      window.addEventListener('resize', closeHandler);
    }, 10);
  }

  // --- 尺寸選擇下拉選單 (全域浮動層，脫離卡片與資料夾層疊限制) ---
  function openSizePicker(itemId, targetEl) {
    const existing = document.querySelector('.size-picker-menu');
    if (existing) existing.remove();

    const menu = document.createElement('div');
    menu.className = 'type-picker-menu size-picker-menu';

    const item = items.find(it => it.id === itemId);
    const currentSize = item ? (item.size || guessSize(item.text, item.typeId)) : 'small';

    const sizeOptions = [
      { id: 'micro', title: '試水溫 (5-10m)', desc: '無法估算或模糊事項，先做 5-10 分鐘建立起步動能' },
      { id: 'small', title: '小 (15-30m)', desc: '微型任務、行政雜事、回信' },
      { id: 'medium', title: '中 (1-2h)', desc: '特定模組、中度專注時段' },
      { id: 'large', title: '大 (2h+)', desc: '重大專案、論文、深度研讀' }
    ];

    sizeOptions.forEach(opt => {
      const optEl = document.createElement('div');
      optEl.className = `type-picker-item ${currentSize === opt.id ? 'active' : ''}`;
      const optTitle = document.createElement('div');
      optTitle.style.fontWeight = '600';
      optTitle.style.fontFamily = 'var(--font-mono)';
      optTitle.textContent = opt.title;
      const optDesc = document.createElement('div');
      optDesc.style.fontSize = '0.72rem';
      optDesc.style.color = 'var(--meta-text)';
      optDesc.style.lineHeight = '1.3';
      optDesc.style.marginTop = '2px';
      optDesc.textContent = opt.desc;
      optEl.appendChild(optTitle);
      optEl.appendChild(optDesc);

      optEl.addEventListener('click', () => {
        if (item) {
          item.size = opt.id;
          item.updatedAt = Date.now();
          saveItems();
          renderAll();
        }
        menu.remove();
      });
      menu.appendChild(optEl);
    });

    // 截止死線設定項目 (從大小選單進入，卡片本身不呈現死線干擾)
    const divider = document.createElement('div');
    divider.style.borderTop = '1px solid var(--border-light)';
    divider.style.margin = '5px 0';
    menu.appendChild(divider);

    const dlOption = document.createElement('div');
    dlOption.className = 'type-picker-item';
    const dlInner = document.createElement('div');
    dlInner.style.fontWeight = '500';
    dlInner.style.fontSize = '0.74rem';
    dlInner.style.color = 'var(--text-color)';
    dlInner.textContent = item && item.deadline ? `截止死線：${item.deadline}` : '設定截止死線 (選填)';
    dlOption.appendChild(dlInner);
    dlOption.addEventListener('click', () => {
      menu.remove();
      openDeadlinePicker(itemId, targetEl);
    });
    menu.appendChild(dlOption);

    document.body.appendChild(menu);

    const rect = targetEl.getBoundingClientRect();
    const menuWidth = 220;
    const menuHeight = menu.offsetHeight || 190;

    let top = rect.bottom + 4;
    let left = rect.left;

    if (top + menuHeight > window.innerHeight - 10) {
      top = Math.max(10, rect.top - menuHeight - 4);
    }
    if (left + menuWidth > window.innerWidth - 10) {
      left = Math.max(10, window.innerWidth - menuWidth - 10);
    }

    menu.style.top = `${top}px`;
    menu.style.left = `${left}px`;

    const closeHandler = (e) => {
      if (!menu.contains(e.target) && e.target !== targetEl) {
        menu.remove();
        document.removeEventListener('click', closeHandler);
        window.removeEventListener('scroll', closeHandler, true);
        window.removeEventListener('resize', closeHandler);
      }
    };
    setTimeout(() => {
      document.addEventListener('click', closeHandler);
      window.addEventListener('scroll', closeHandler, true);
      window.addEventListener('resize', closeHandler);
    }, 10);
  }

  // --- 四象限輕重緩急客觀自動判定引擎 ---
  // 支援手動指定與系統依「任務大小」與「截止死線」客觀自動分流
  function getComputedQuadrant(item) {
    if (!item) return 'q4';
    const quadrantItem = item.parentId ? (getParentItem(item) || item) : item;
    if (quadrantItem.manualQuadrant && ['q1', 'q2', 'q3', 'q4'].includes(quadrantItem.manualQuadrant.toLowerCase())) {
      return quadrantItem.manualQuadrant.toLowerCase();
    }
    const size = quadrantItem.size || guessSize(quadrantItem.text, quadrantItem.typeId) || 'small';
    const isImportant = (size === 'large' || size === 'medium');

    let isUrgent = false;
    if (quadrantItem.deadline) {
      const now = new Date();
      const todayStr = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
      const deadlineDate = new Date(quadrantItem.deadline + 'T23:59:59');
      const diffMs = deadlineDate.getTime() - now.getTime();
      const diffDays = Math.ceil(diffMs / (1000 * 60 * 60 * 24));
      // 2 天內到期或已過期皆為緊急
      if (diffDays <= 2 || quadrantItem.deadline <= todayStr) {
        isUrgent = true;
      }
    } else {
      // 若無死線，偵測任務標題是否有急迫字眼
      const text = (quadrantItem.text || '').toLowerCase();
      if (text.includes('急') || text.includes('馬上') || text.includes('立刻') || text.includes('今天內') || text.includes('盡快') || text.includes('asap')) {
        isUrgent = true;
      }
    }

    if (isImportant && isUrgent) return 'q1';
    if (isImportant && !isUrgent) return 'q2';
    if (!isImportant && isUrgent) return 'q3';
    return 'q4';
  }

  function getQuadrantInfo(item) {
    const quadrantItem = item && item.parentId ? (getParentItem(item) || item) : item;
    const quadId = getComputedQuadrant(item);
    const isManual = !!(quadrantItem.manualQuadrant && ['q1', 'q2', 'q3', 'q4'].includes(quadrantItem.manualQuadrant.toLowerCase()));
    const size = quadrantItem.size || guessSize(quadrantItem.text, quadrantItem.typeId) || 'small';
    const sizeMap = { micro: '試水溫 (5-10m 微步)', small: '小任務 (15-30m 瑣事)', medium: '中型任務 (1-2h 專注)', large: '大型任務 (深度專案)' };
    const sizeText = sizeMap[size] || '試水溫';

    let dlStatus = '未設定死線';
    if (quadrantItem.deadline) {
      const now = new Date();
      const todayStr = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
      const diffMs = new Date(quadrantItem.deadline + 'T23:59:59').getTime() - now.getTime();
      const diffDays = Math.ceil(diffMs / (1000 * 60 * 60 * 24));
      if (diffDays <= 0 || quadrantItem.deadline <= todayStr) {
        dlStatus = `今日或已逾期 (${quadrantItem.deadline})`;
      } else {
        dlStatus = `剩餘 ${diffDays} 天 (${quadrantItem.deadline})`;
      }
    }

    const manualPrefix = isManual ? '【手動指定】' : '【系統判定】';

    if (quadId === 'q1') {
      return {
        id: 'q1',
        badge: '迫在眉睫',
        title: '重要且緊急',
        color: '#f87171',
        desc: isManual
          ? `${manualPrefix}已手動指定為 Q1 緊急重要，將同步至所有裝置。`
          : `${manualPrefix}屬於${sizeText}且【${dlStatus}】，具備高核心價值與急迫時限，判定為優先處置焦點。`
      };
    }
    if (quadId === 'q2') {
      return {
        id: 'q2',
        badge: '核心深耕',
        title: '重要不急',
        color: '#38bdf8',
        desc: isManual
          ? `${manualPrefix}已手動指定為 Q2 核心深耕，將同步至所有裝置。`
          : `${manualPrefix}屬於${sizeText}且【${dlStatus}】，具備高核心價值但無急迫壓力，是成長最重要的沉浸區。`
      };
    }
    if (quadId === 'q3') {
      return {
        id: 'q3',
        badge: '瑣事速辦',
        title: '緊急瑣事',
        color: '#fbbf24',
        desc: isManual
          ? `${manualPrefix}已手動指定為 Q3 瑣事速辦，將同步至所有裝置。`
          : `${manualPrefix}屬於${sizeText}且【${dlStatus}】，行政瑣事期限逼近，花少許時間順手清空即可。`
      };
    }
    return {
      id: 'q4',
      badge: '順手雜項',
      title: '低壓順手',
      color: '#94a3b8',
      desc: isManual
        ? `${manualPrefix}已手動指定為 Q4 餘裕順手，將同步至所有裝置。`
        : `${manualPrefix}屬於${sizeText}且【${dlStatus}】，低精神負擔備用清單，有餘力或零碎空檔再執行。`
    };
  }

  // --- 截止死線與象限設定浮動選單 ---
  function openDeadlinePicker(itemId, targetEl) {
    const existing = document.querySelector('.quadrant-picker-menu');
    if (existing) existing.remove();

    const item = items.find(it => it.id === itemId);
    if (!item) return;

    const menu = document.createElement('div');
    menu.className = 'quadrant-picker-menu';

    // 標題列
    const headerRow = document.createElement('div');
    headerRow.style.display = 'flex';
    headerRow.style.alignItems = 'center';
    headerRow.style.justifyContent = 'space-between';

    const titleEl = document.createElement('div');
    titleEl.className = 'quadrant-picker-title';
    titleEl.textContent = '截止死線與象限設定';

    const closeBtn = document.createElement('button');
    closeBtn.type = 'button';
    closeBtn.className = 'btn-clear-deadline';
    closeBtn.innerHTML = '&times;';
    closeBtn.style.padding = '0 6px';
    closeBtn.style.fontSize = '1.1rem';
    closeBtn.addEventListener('click', () => menu.remove());

    headerRow.appendChild(titleEl);
    headerRow.appendChild(closeBtn);
    menu.appendChild(headerRow);

    const hintEl = document.createElement('div');
    hintEl.className = 'quadrant-picker-hint';
    hintEl.textContent = '預設由系統自動判定輕重緩急。您亦可於下方直接指定象限或死線，所有屬性皆可跨裝置同步。';
    menu.appendChild(hintEl);

    // 快捷日期標籤列
    const quickChips = document.createElement('div');
    quickChips.className = 'deadline-quick-chips';

    function formatDate(d) {
      return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    }

    const todayDate = new Date();
    const todayStr = formatDate(todayDate);

    const tmrDate = new Date();
    tmrDate.setDate(tmrDate.getDate() + 1);
    const tmrStr = formatDate(tmrDate);

    const friDate = new Date();
    const currentDay = friDate.getDay();
    const diffToFri = (5 - currentDay + 7) % 7;
    friDate.setDate(friDate.getDate() + (diffToFri === 0 ? 7 : diffToFri));
    const friStr = formatDate(friDate);

    const nextMonDate = new Date();
    const diffToNextMon = (1 - nextMonDate.getDay() + 7) % 7 || 7;
    nextMonDate.setDate(nextMonDate.getDate() + diffToNextMon);
    const monStr = formatDate(nextMonDate);

    const quickOptions = [
      { label: '今天', val: todayStr },
      { label: '明天', val: tmrStr },
      { label: '本週五', val: friStr },
      { label: '下週一', val: monStr },
      { label: '清除死線', val: null }
    ];

    // 日期輸入列
    const deadlineRow = document.createElement('div');
    deadlineRow.className = 'quadrant-deadline-row';

    const dateInput = document.createElement('input');
    dateInput.type = 'date';
    dateInput.className = 'quadrant-date-input';
    dateInput.value = item.deadline || '';

    // 即時系統診斷區塊
    const infoBox = document.createElement('div');
    infoBox.className = 'deadline-auto-info';

    function updateInfoDisplay() {
      const qInfo = getQuadrantInfo(item);
      const isManual = !!(item.manualQuadrant && ['q1', 'q2', 'q3', 'q4'].includes(item.manualQuadrant.toLowerCase()));
      infoBox.innerHTML = '';
      const badgeDiv = document.createElement('div');
      badgeDiv.className = 'deadline-auto-badge';
      badgeDiv.style.color = qInfo.color;
      badgeDiv.textContent = `${isManual ? '手動指定' : '自動推估'}：${qInfo.badge} (${qInfo.title})`;
      const descDiv = document.createElement('div');
      descDiv.className = 'deadline-auto-desc';
      descDiv.textContent = qInfo.desc;
      infoBox.appendChild(badgeDiv);
      infoBox.appendChild(descDiv);
    }

    function applyDeadline(newVal) {
      item.deadline = newVal;
      if (!item.manualQuadrant) {
        item.quadrant = getComputedQuadrant(item);
      }
      item.updatedAt = Date.now();
      dateInput.value = newVal || '';
      saveItems();
      renderAll();
      updateInfoDisplay();
      const matrixModal = document.getElementById('modalMatrix');
      if (matrixModal && matrixModal.style.display === 'flex') {
        renderMatrixModal();
      }
    }

    quickOptions.forEach(opt => {
      const chipBtn = document.createElement('button');
      chipBtn.type = 'button';
      chipBtn.className = 'deadline-chip-btn';
      chipBtn.textContent = opt.label;
      chipBtn.addEventListener('click', () => {
        applyDeadline(opt.val);
        if (!opt.val) showToast('已清除死線');
        else showToast(`死線已設為 ${opt.label} (${opt.val})`);
      });
      quickChips.appendChild(chipBtn);
    });

    dateInput.addEventListener('change', (e) => {
      applyDeadline(e.target.value ? e.target.value : null);
    });

    const btnClear = document.createElement('button');
    btnClear.type = 'button';
    btnClear.className = 'btn-clear-deadline';
    btnClear.textContent = '清除';
    btnClear.addEventListener('click', () => {
      applyDeadline(null);
      showToast('已清除死線');
    });

    deadlineRow.appendChild(dateInput);
    deadlineRow.appendChild(btnClear);

    menu.appendChild(quickChips);
    menu.appendChild(deadlineRow);

    // 象限自訂或自動推估列
    const quadRow = document.createElement('div');
    quadRow.className = 'quadrant-selector-row';

    const quadLabel = document.createElement('div');
    quadLabel.className = 'quadrant-selector-label';
    const quadrantParent = item.parentId ? getParentItem(item) : null;
    quadLabel.textContent = quadrantParent ? '輕重緩急象限（沿用母任務）：' : '輕重緩急象限設定：';
    quadRow.appendChild(quadLabel);

    const quadChips = document.createElement('div');
    quadChips.className = 'quadrant-chips-wrap';

    const quadOptions = [
      { id: null, label: '自動推估' },
      { id: 'q1', label: 'Q1 緊急重要' },
      { id: 'q2', label: 'Q2 核心深耕' },
      { id: 'q3', label: 'Q3 瑣事速辦' },
      { id: 'q4', label: 'Q4 餘裕順手' }
    ];

    function renderQuadChips() {
      quadChips.innerHTML = '';
      const quadrantSource = quadrantParent || item;
      const currentManual = quadrantSource.manualQuadrant ? quadrantSource.manualQuadrant.toLowerCase() : null;
      quadOptions.forEach(qOpt => {
        const qBtn = document.createElement('button');
        qBtn.type = 'button';
        const isActive = (qOpt.id === currentManual) || (!qOpt.id && !currentManual);
        qBtn.className = `quadrant-chip-btn ${isActive ? 'active' : ''}`;
        qBtn.textContent = qOpt.label;
        qBtn.disabled = !!quadrantParent;
        qBtn.addEventListener('click', () => {
          if (quadrantParent) return;
          item.manualQuadrant = qOpt.id;
          item.quadrant = getComputedQuadrant(item);
          item.updatedAt = Date.now();
          saveItems();
          renderAll();
          renderQuadChips();
          updateInfoDisplay();
          const matrixModal = document.getElementById('modalMatrix');
          if (matrixModal && matrixModal.style.display === 'flex') {
            renderMatrixModal();
          }
          showToast(qOpt.id ? `象限已手動指定為 ${qOpt.label}` : '已切換為系統自動推估象限');
        });
        quadChips.appendChild(qBtn);
      });
    }

    renderQuadChips();
    quadRow.appendChild(quadChips);
    menu.appendChild(quadRow);
    if (quadrantParent) {
      const quadrantHint = document.createElement('div');
      quadrantHint.className = 'quadrant-picker-hint';
      quadrantHint.textContent = `子任務的四象限只依母任務「${quadrantParent.text}」計算；deadline 與花費時間可在上方分開設定。`;
      menu.appendChild(quadrantHint);
    }

    updateInfoDisplay();
    menu.appendChild(infoBox);

    // 完成按鈕
    const finishRow = document.createElement('div');
    finishRow.style.display = 'flex';
    finishRow.style.justifyContent = 'flex-end';
    finishRow.style.marginTop = '4px';

    const btnDone = document.createElement('button');
    btnDone.type = 'button';
    btnDone.className = 'btn-secondary';
    btnDone.style.padding = '4px 12px';
    btnDone.style.fontSize = '0.78rem';
    btnDone.textContent = '完成';
    btnDone.addEventListener('click', () => menu.remove());
    finishRow.appendChild(btnDone);
    menu.appendChild(finishRow);

    document.body.appendChild(menu);

    // 視窗邊界定位
    const rect = targetEl.getBoundingClientRect();
    const menuWidth = 295;
    const menuHeight = menu.offsetHeight || 330;

    let top = rect.bottom + 4;
    let left = rect.left;

    if (top + menuHeight > window.innerHeight - 10) {
      top = Math.max(10, rect.top - menuHeight - 4);
    }
    if (left + menuWidth > window.innerWidth - 10) {
      left = Math.max(10, window.innerWidth - menuWidth - 10);
    }

    menu.style.top = `${top}px`;
    menu.style.left = `${left}px`;

    const closeHandler = (e) => {
      if (!menu.contains(e.target) && e.target !== targetEl) {
        menu.remove();
        document.removeEventListener('click', closeHandler);
        window.removeEventListener('scroll', closeHandler, true);
        window.removeEventListener('resize', closeHandler);
      }
    };
    setTimeout(() => {
      document.addEventListener('click', closeHandler);
      window.addEventListener('scroll', closeHandler, true);
      window.addEventListener('resize', closeHandler);
    }, 10);
  }

  // --- 四象限矩陣總覽 (Eisenhower Matrix) ---
  let activeMatrixScope = 'active'; // 'active' | 'today' | 'week' | 'keep'

  function openMatrixModal() {
    renderMatrixModal();
    const modal = document.getElementById('modalMatrix');
    if (modal) modal.style.display = 'flex';
  }

  function renderMatrixModal() {
    const container = document.getElementById('matrixGridContainer');
    if (!container) return;
    container.innerHTML = '';

    // 依篩選範圍挑選項目
    let filteredItems = items.filter(it => !it.done && !it.parentId && !it.isRoutine);
    if (activeMatrixScope === 'today') {
      filteredItems = filteredItems.filter(it => it.bucket === 'today');
    } else if (activeMatrixScope === 'week') {
      filteredItems = filteredItems.filter(it => it.bucket === 'week');
    } else if (activeMatrixScope === 'keep') {
      filteredItems = filteredItems.filter(it => it.bucket === 'keep');
    }

    const quadrantConfig = [
      { id: 'q1', title: '重要且緊急', subtitle: '燃眉之急・危機處理・立即攻克', color: '#f87171', borderClass: 'box-q1' },
      { id: 'q2', title: '重要不急', subtitle: '核心目標・長期價值・專注深耕', color: '#38bdf8', borderClass: 'box-q2' },
      { id: 'q3', title: '緊急瑣事', subtitle: '瑣碎突發・干擾事項・快速消化', color: '#fbbf24', borderClass: 'box-q3' },
      { id: 'q4', title: '低壓順手', subtitle: '低價值干擾・順便進行・考慮放生', color: '#94a3b8', borderClass: 'box-q4' }
    ];

    quadrantConfig.forEach(quad => {
      const qItems = filteredItems.filter(it => getComputedQuadrant(it) === quad.id);

      const box = document.createElement('div');
      box.className = `matrix-quadrant-box ${quad.borderClass}`;
      box.dataset.quadrant = quad.id;

      // 拖曳放置目標 (Drop Zone)
      box.addEventListener('dragover', (e) => {
        e.preventDefault();
        e.dataTransfer.dropEffect = 'move';
        box.classList.add('drag-over');
      });
      box.addEventListener('dragleave', (e) => {
        if (!box.contains(e.relatedTarget)) {
          box.classList.remove('drag-over');
        }
      });
      box.addEventListener('drop', (e) => {
        e.preventDefault();
        box.classList.remove('drag-over');
        const itemId = e.dataTransfer.getData('text/plain');
        if (!itemId) return;
        const targetItem = items.find(it => it.id === itemId);
        if (!targetItem) return;

        const targetQuadId = quad.id; // 'q1', 'q2', 'q3', 'q4'
        if (targetItem.manualQuadrant === targetQuadId) return;

        targetItem.manualQuadrant = targetQuadId;
        targetItem.quadrant = targetQuadId;
        targetItem.updatedAt = Date.now();
        saveItems();
        renderAll();
        renderMatrixModal();
        showToast(`已將任務移至 ${quad.title} (${quad.id.toUpperCase()})`);
      });

      const header = document.createElement('div');
      header.className = 'matrix-quadrant-header';

      const title = document.createElement('div');
      title.className = 'matrix-quadrant-title';
      title.style.color = quad.color;
      title.textContent = quad.title;

      const count = document.createElement('span');
      count.className = 'matrix-quadrant-count';
      count.textContent = `${qItems.length} 件`;

      header.appendChild(title);
      header.appendChild(count);
      box.appendChild(header);

      const desc = document.createElement('div');
      desc.className = 'matrix-quadrant-desc';
      desc.textContent = quad.subtitle;
      box.appendChild(desc);

      const itemsList = document.createElement('div');
      itemsList.className = 'matrix-quadrant-items';

      if (qItems.length === 0) {
        const empty = document.createElement('div');
        empty.className = 'empty-neutral';
        empty.style.padding = '24px 0';
        empty.style.fontSize = '0.78rem';
        empty.textContent = '此象限尚無待辦事項 (可將卡片拖曳至此)';
        itemsList.appendChild(empty);
      } else {
        qItems.forEach(it => {
          const card = document.createElement('div');
          card.className = `matrix-item-card ${it.isNow ? 'is-now' : ''}`;
          card.draggable = true;

          card.addEventListener('dragstart', (e) => {
            e.dataTransfer.setData('text/plain', it.id);
            e.dataTransfer.effectAllowed = 'move';
            card.classList.add('is-dragging');
          });
          card.addEventListener('dragend', () => {
            card.classList.remove('is-dragging');
            document.querySelectorAll('.matrix-quadrant-box').forEach(b => b.classList.remove('drag-over'));
          });

          const mainRow = document.createElement('div');
          mainRow.className = 'matrix-item-main';

          const chk = document.createElement('input');
          chk.type = 'checkbox';
          chk.className = 'card-check';
          chk.checked = !!it.done;
          chk.addEventListener('change', (e) => {
            toggleItemDone(it.id, e.target.checked);
            renderMatrixModal();
          });

          const textEl = document.createElement('div');
          textEl.className = 'matrix-item-text';
          textEl.textContent = it.text;

          mainRow.appendChild(chk);
          mainRow.appendChild(textEl);
          card.appendChild(mainRow);

          // Meta Row
          const metaRow = document.createElement('div');
          metaRow.className = 'matrix-item-meta';

          const tagsWrap = document.createElement('div');
          tagsWrap.className = 'matrix-item-tags';

          const bucketLabels = { today: '今日', week: '這週', keep: '保溫', inbox: '收集箱', release: '放生' };
          const bucketTag = document.createElement('span');
          bucketTag.className = 'chip';
          bucketTag.style.background = 'rgba(255,255,255,0.05)';
          bucketTag.textContent = bucketLabels[it.bucket] || it.bucket;
          tagsWrap.appendChild(bucketTag);

          const sizeTag = document.createElement('span');
          const itSize = it.size || guessSize(it.text, it.typeId);
          sizeTag.className = `chip chip-size chip-size-${itSize}`;
          const sizeLabels = { small: '小', medium: '中', large: '大' };
          sizeTag.textContent = sizeLabels[itSize] || '小';
          tagsWrap.appendChild(sizeTag);

          // 在矩陣總覽視圖中，因屬宏觀規劃，顯示死線供調配
          if (it.deadline) {
            const dlTag = document.createElement('span');
            dlTag.className = 'chip';
            dlTag.style.background = 'rgba(192, 132, 252, 0.12)';
            dlTag.style.color = '#c084fc';
            dlTag.style.border = '1px solid rgba(192, 132, 252, 0.3)';
            dlTag.textContent = it.deadline.substring(5);
            tagsWrap.appendChild(dlTag);
          }

          metaRow.appendChild(tagsWrap);

          // Actions
          const actionsWrap = document.createElement('div');
          actionsWrap.className = 'matrix-item-actions';

          // 調整死線按鈕 (代替手動切換象限，讓系統自動重算象限)
          const btnDeadline = document.createElement('button');
          btnDeadline.className = 'btn-matrix-shift';
          btnDeadline.textContent = it.deadline ? it.deadline.substring(5) : '設死線';
          btnDeadline.title = '點擊設定或調整死線（系統會自動重新計算象限）';
          btnDeadline.addEventListener('click', (e) => {
            e.stopPropagation();
            openDeadlinePicker(it.id, btnDeadline);
          });
          actionsWrap.appendChild(btnDeadline);

          const btnNow = document.createElement('button');
          btnNow.className = `btn-matrix-shift ${it.isNow ? 'is-active' : ''}`;
          btnNow.style.color = it.isNow ? 'var(--accent-primary)' : 'inherit';
          btnNow.textContent = it.isNow ? '取消「現在」' : '設為「現在」';
          btnNow.addEventListener('click', () => {
            toggleItemNow(it.id);
            renderMatrixModal();
          });
          actionsWrap.appendChild(btnNow);

          metaRow.appendChild(actionsWrap);
          card.appendChild(metaRow);
          itemsList.appendChild(card);
        });
      }

      box.appendChild(itemsList);
      container.appendChild(box);
    });
  }

  // --- 幫我選：依條件推薦引擎 (Auto-Decide) ---
  let autoDecideCandidates = [];
  let autoDecideCurrentIndex = 0;
  let autoDecidePreviewItemId = null;

  function runAutoDecideTask() {
    // 優先挑選未完成之活躍項目 (今日 > 這週 > 保溫)
    const activeItems = items.filter(it => {
      if (it.done || it.isRoutine) return false;
      if (!it.parentId) return true;
      const parent = getParentItem(it);
      return !!parent && !parent.done;
    });
    if (activeItems.length === 0) {
      showToast('工作桌目前沒有任何待辦任務，請先新增幾項任務！');
      return;
    }

    const todayItems = activeItems.filter(it => it.bucket === 'today');
    const weekItems = activeItems.filter(it => it.bucket === 'week');
    const keepItems = activeItems.filter(it => it.bucket === 'keep');

    let pool = [];
    if (todayItems.length > 0) {
      pool = todayItems;
    } else if (weekItems.length > 0) {
      pool = weekItems;
    } else if (keepItems.length > 0) {
      pool = keepItems;
    } else {
      pool = activeItems;
    }

    // 計算每個任務的加權分數與決策理由
    const scoredList = pool.map(item => {
      let score = 0;
      const reasons = [];

      // 1. 系統客觀判定四象限基本權重
      const quad = getComputedQuadrant(item);
      if (quad === 'q1') {
        score += 100;
        reasons.push('系統自動判定【Q1 迫在眉睫】核心焦點');
      } else if (quad === 'q2') {
        score += 70;
        reasons.push('系統自動判定【Q2 核心深耕】重要推進');
      } else if (quad === 'q3') {
        score += 40;
        reasons.push('系統自動判定【Q3 瑣事速辦】待快速消化');
      } else {
        score += 15;
        reasons.push('系統自動判定【Q4 順手雜項】備用項目');
      }

      // 2. 截止死線臨近度加權 (隱形死線)
      if (item.deadline) {
        const now = new Date();
        const todayStr = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
        const deadlineDate = new Date(item.deadline + 'T23:59:59');
        const diffMs = deadlineDate.getTime() - now.getTime();
        const diffDays = Math.ceil(diffMs / (1000 * 60 * 60 * 24));

        if (diffDays <= 0 || item.deadline <= todayStr) {
          score += 85;
          reasons.push('截止死線就在今天（或已逾期），迫在眉睫');
        } else if (diffDays <= 2) {
          score += 50;
          reasons.push(`死線將在 ${diffDays} 天內到期`);
        } else if (diffDays <= 7) {
          score += 25;
          reasons.push('本週內有死線需要推進');
        } else {
          score += 10;
        }
      }

      // 3. 生理節律與當前時段適配
      const currentHour = (new Date()).getHours();
      const itemSize = item.size || guessSize(item.text, item.typeId);

      if (currentHour >= 6 && currentHour < 12) {
        // 早晨/上午：專注力最佳
        if (itemSize === 'large' && (quad === 'q1' || quad === 'q2')) {
          score += 30;
          reasons.push('早晨精神飽滿，是攻克大任務的最佳時機');
        } else if (itemSize === 'medium') {
          score += 20;
          reasons.push('上午時段適合中度專注推進');
        } else {
          score += 10;
        }
      } else if (currentHour >= 12 && currentHour < 18) {
        // 下午：穩定推進
        if (itemSize === 'medium') {
          score += 25;
          reasons.push('下午適合穩定推進 1-2 小時專注任務');
        } else if (itemSize === 'small') {
          score += 20;
          reasons.push('下午適合清理部分小任務');
        } else {
          score += 10;
        }
      } else {
        // 晚間/深夜 (18:00 - 05:00)：意志力遞減，避免心理壓力抗拒，優先推小任務
        if (itemSize === 'micro') {
          score += 40;
          reasons.push('晚間時段意志力有限，選 5-10m 試水溫起步阻力最低');
        } else if (itemSize === 'small') {
          score += 35;
          reasons.push('晚間時段適合推進 15-30m 小任務');
        } else if (item.typeId === 'tidy' || item.typeId === 'admin') {
          score += 25;
          reasons.push('晚間適合做整理或行政雜務');
        } else if (itemSize === 'large') {
          score -= 20; // 深夜降低大任務權重，防拖延崩潰
        }
      }

      // 4. 工作桌池加成
      if (item.bucket === 'today') {
        score += 40;
      } else if (item.bucket === 'week') {
        score += 10;
      }

      return {
        item,
        score,
        reasonSummary: reasons.slice(0, 2).join('，') + '。'
      };
    });

    // 依分數降序排列
    scoredList.sort((a, b) => b.score - a.score);

    autoDecideCandidates = scoredList;
    autoDecideCurrentIndex = 0;

    applyAutoDecideCandidate(0);
  }

  function applyAutoDecideCandidate(index) {
    if (!autoDecideCandidates || autoDecideCandidates.length === 0) return;
    if (index >= autoDecideCandidates.length) {
      index = 0;
    }
    autoDecideCurrentIndex = index;
    const candidate = autoDecideCandidates[index];
    const item = candidate.item;

    // 僅記錄預覽候選任務 ID，不提前更改任務狀態，待使用者確認才設為現在
    autoDecidePreviewItemId = item.id;

    // 填入彈窗內容
    const modal = document.getElementById('modalAutoDecide');
    const titleEl = document.getElementById('autoDecideTaskTitle');
    const quadBadge = document.getElementById('autoDecideQuadrantBadge');
    const sizeBadge = document.getElementById('autoDecideSizeBadge');
    const bucketBadge = document.getElementById('autoDecideBucketBadge');
    const reasonText = document.getElementById('autoDecideReasonText');

    if (titleEl) titleEl.textContent = getRecommendationDisplayText(item);

    const quadInfo = getQuadrantInfo(item);
    if (quadBadge) {
      quadBadge.className = `chip chip-quadrant chip-quadrant-${quadInfo.id}`;
      quadBadge.textContent = quadInfo.badge;
    }

    const itemSize = item.size || 'micro';
    const sizeLabels = { micro: '試水溫 5-10m', small: '小 15-30m', medium: '中 1-2h', large: '大 2h+' };
    if (sizeBadge) {
      sizeBadge.className = `chip chip-size chip-size-${itemSize}`;
      sizeBadge.textContent = sizeLabels[itemSize] || '試水溫 5-10m';
    }

    const bucketLabels = { today: '今日工作桌', week: '本週工作桌', keep: '保溫', inbox: '收集箱' };
    if (bucketBadge) {
      const recommendationTag = getRecommendationTag(item);
      bucketBadge.textContent = recommendationTag
        ? `${bucketLabels[item.bucket] || '工作桌'} · ${recommendationTag}`
        : (bucketLabels[item.bucket] || '工作桌');
    }

    if (reasonText) {
      reasonText.textContent = `推薦理由：${candidate.reasonSummary}`;
    }

    if (modal) modal.style.display = 'flex';
  }

  // --- 常駐環境推薦引擎 (Ambient Suggestion Engine) ---
  function getAmbientCandidates() {
    const now = new Date();
    const currentHour = now.getHours();
    const todayStr = getTodayDateStr();

    // 候選池：主要任務或其未完成子任務。常規與生活習慣由獨立的生活泡泡呈現，不搶占專注推薦欄。
    const pool = [];
    items.filter(it => !it.done && !it.parentId && !it.isRoutine).forEach(item => {
      const subtasks = getSubtasks(item.id).filter(sub => !sub.done && !sub.isRoutine);
      if (subtasks.length > 0) {
        pool.push(...subtasks);
      } else if (item.bucket === 'today' || item.bucket === 'week') {
        pool.push(item);
      }
    });

    if (pool.length === 0) return [];

    const scored = pool.map(item => {
      const parent = getParentItem(item);
      const contextItem = parent || item;
      let score = 0;
      const reasons = [];

      if (item.isRoutine) {
        score += 65;
        const trigger = item.routineTrigger || 'recharge';
        if (trigger === 'recharge' && (currentUserState.energy === 'low' || currentUserState.flow === 'stuck')) {
          score += 55;
          reasons.push('身心疲憊或卡關時，適合執行此習慣重置大腦');
        } else if (trigger === 'high' && currentUserState.energy === 'high') {
          score += 45;
          reasons.push('目前體能充沛，適合進行高強度習慣');
        } else if (trigger === 'evening' && currentHour >= 17) {
          score += 45;
          reasons.push('傍晚晚間時段，是養成此生活習慣的黃金期');
        } else {
          score += 25;
          reasons.push('今日日常習慣待完成');
        }
      } else {
        const quad = getComputedQuadrant(item);
        const itemSize = item.size || guessSize(item.text, item.typeId);

        // 1. 四象限基礎權重
        if (quad === 'q1') {
          score += 90;
          reasons.push('Q1 迫在眉睫核心焦點');
        } else if (quad === 'q2') {
          score += 70;
          reasons.push('Q2 重要深耕項目');
        } else if (quad === 'q3') {
          score += 40;
          reasons.push('Q3 瑣事速辦');
        } else {
          score += 20;
          reasons.push('順手雜項');
        }

        // 2. 死線臨近度
        if (item.deadline || contextItem.deadline) {
          const deadline = item.deadline || contextItem.deadline;
          if (deadline <= todayStr) {
            score += 60;
            reasons.push('死線就在今天');
          } else {
            const diffDays = Math.ceil((new Date(deadline + 'T23:59:59').getTime() - now.getTime()) / (1000 * 60 * 60 * 24));
            if (diffDays <= 2) {
              score += 35;
              reasons.push(`${diffDays} 天內到期`);
            }
          }
        }

        // 3. 使用者當前身心二維狀態適配
        const { energy, flow } = currentUserState;
        if (energy === 'high' && flow === 'smooth') {
          if (itemSize === 'large' || itemSize === 'medium') {
            score += 45;
            reasons.push('精神飽滿且思緒順暢，是攻克大任務的最佳時機');
          }
        } else if (energy === 'high' && flow === 'stuck') {
          if (itemSize === 'micro' || itemSize === 'small' || item.typeId === 'hands_on') {
            score += 40;
            reasons.push('體能充足但思緒卡關，建議切換動手做或小題目');
          }
        } else if (energy === 'low' && flow === 'smooth') {
          if (itemSize === 'small' || item.typeId === 'admin' || item.typeId === 'tidy') {
            score += 40;
            reasons.push('手感順暢但已略感疲態，適合行政收尾與整理');
          }
        } else if (energy === 'low' && flow === 'stuck') {
          if (itemSize === 'micro') {
            score += 55;
            reasons.push('大腦疲憊過載，建議只花 5-10m 試水溫起步');
          } else if (itemSize === 'large') {
            score -= 50; // 降低大任務避免抗拒
          }
        }

        // 4. 工作桌位置加權
        if (item.bucket === 'today') {
          score += 30;
        } else if (item.bucket === 'week') {
          score += 10;
        }
      }

      if (parent) {
        reasons.unshift(`子任務：${parent.text}`);
      }

      return {
        item,
        score,
        reasonSummary: reasons.slice(0, 2).join(' · ') || '符合目前節奏',
        reasonDetails: reasons
      };
    });

    scored.sort((a, b) => b.score - a.score);
    return scored;
  }

  function renderAmbientSuggestion() {
    const bar = document.getElementById('ambientSuggestionBar');
    if (!bar) return;

    if (ambientDismissed) {
      bar.style.display = 'none';
      return;
    }

    const stateTextEl = document.getElementById('ambientStateText');
    const prefixEl = document.getElementById('ambientTaskPrefix');
    const titleEl = document.getElementById('ambientTaskTitle');
    const chipsEl = document.getElementById('ambientTaskChips');
    const reasonEl = document.getElementById('ambientReasonText');
    const reasonDetailEl = document.getElementById('ambientReasonDetail');
    const btnAccept = document.getElementById('btnAmbientAccept');

    const stateLabels = {
      'high_smooth': '狀態：充沛 · 順暢',
      'high_stuck': '狀態：充沛 · 卡關',
      'low_smooth': '狀態：疲憊 · 順暢',
      'low_stuck': '狀態：疲憊 · 卡關'
    };
    const key = `${currentUserState.energy}_${currentUserState.flow}`;
    if (stateTextEl) stateTextEl.textContent = stateLabels[key] || '狀態：點擊切換';

    const nowItem = items.find(it => it.isNow && !it.done);
    if (nowItem) {
      bar.style.display = 'block';
      if (prefixEl) prefixEl.textContent = '專注中';
      if (titleEl) titleEl.textContent = nowItem.text;
      if (chipsEl) {
        chipsEl.innerHTML = '';
        const chip = document.createElement('span');
        chip.className = 'chip chip-now';
        chip.textContent = '● 現在做這個';
        chipsEl.appendChild(chip);
      }
      if (reasonEl) reasonEl.textContent = '目前工作桌已鎖定此任務，點擊右側可直接開啟沉浸專注。';
      if (reasonDetailEl) {
        reasonDetailEl.style.display = 'none';
        reasonDetailEl.textContent = '';
      }
      if (btnAccept) btnAccept.textContent = '進入專注';
      return;
    }

    const candidates = getAmbientCandidates();
    ambientCandidates = candidates;

    if (candidates.length === 0) {
      bar.style.display = 'none';
      return;
    }

    if (ambientCurrentIndex >= candidates.length) {
      ambientCurrentIndex = 0;
    }

    const pick = candidates[ambientCurrentIndex];
    const item = pick.item;

    bar.style.display = 'block';
    if (prefixEl) prefixEl.textContent = item.isRoutine ? '習慣推薦' : (getRecommendationTag(item) || '環境推薦');
    if (titleEl) titleEl.textContent = getRecommendationDisplayText(item);
    if (chipsEl) {
      chipsEl.innerHTML = '';
      if (item.isRoutine) {
        const rChip = document.createElement('span');
        rChip.className = 'chip chip-routine';
        rChip.textContent = '每日習慣';
        chipsEl.appendChild(rChip);
      } else {
        const qInfo = getQuadrantInfo(item);
        const qChip = document.createElement('span');
        qChip.className = `chip chip-quadrant chip-quadrant-${qInfo.id}`;
        qChip.textContent = qInfo.badge;
        chipsEl.appendChild(qChip);
        const recommendationTag = getRecommendationTag(item);
        if (recommendationTag) {
          const subtaskChip = document.createElement('span');
          subtaskChip.className = 'chip chip-subtask';
          subtaskChip.textContent = recommendationTag;
          chipsEl.appendChild(subtaskChip);
        }
      }
    }
    if (reasonEl) reasonEl.textContent = pick.reasonSummary;
    if (reasonDetailEl) {
      reasonDetailEl.style.display = 'none';
      reasonDetailEl.textContent = (pick.reasonDetails || []).join(' / ');
    }
    if (btnAccept) btnAccept.textContent = '聚焦現在';
  }

  function handleAmbientAccept() {
    const nowItem = items.find(it => it.isNow && !it.done);
    if (nowItem) {
      openKairosFocusModal(nowItem);
      return;
    }

    if (!ambientCandidates || ambientCandidates.length === 0) return;
    const pick = ambientCandidates[ambientCurrentIndex];
    if (!pick) return;
    const item = pick.item;

    if (item.isRoutine) {
      setAsNow(item.id);
      showToast(`已聚焦習慣「${item.text}」`);
    } else {
      setAsNow(item.id);
      showToast(`已採納推薦，聚焦「${item.text}」！`);
    }
    renderAll();
  }

  function handleAmbientNext() {
    if (!ambientCandidates || ambientCandidates.length === 0) return;
    ambientCurrentIndex = (ambientCurrentIndex + 1) % ambientCandidates.length;
    renderAmbientSuggestion();
  }

  function handleAmbientDismiss() {
    ambientDismissed = true;
    const bar = document.getElementById('ambientSuggestionBar');
    if (bar) bar.style.display = 'none';
  }

  function toggleAmbientReasonDetail() {
    const detail = document.getElementById('ambientReasonDetail');
    if (!detail || !detail.textContent) return;
    const isHidden = detail.style.display === 'none' || !detail.style.display;
    detail.style.display = isHidden ? 'block' : 'none';
  }

  // --- 懸浮生活與常規習慣泡泡 (Habit Floating Bubble - 無 Emoji 極簡風格) ---
  let activeHabitBubbleItem = null;

  function checkAndRenderHabitBubble() {
    const container = document.getElementById('habitBubbleContainer');
    if (!container) return;
    activeHabitBubbleItem = null;
    const action = document.getElementById('btnHabitBubbleStart');
    const dismiss = document.getElementById('btnHabitBubbleDismiss');
    const nowItem = items.find(it => it.isNow && !it.done);
    const focusedRoutine = nowItem?.isRoutine && !settings.focusLockEnabled;
    action.textContent = focusedRoutine ? '完成' : '開工';
    action.title = focusedRoutine ? '記錄習慣打卡' : '立即開工專注';
    dismiss.title = focusedRoutine ? '取消專注' : '今日收起不再提醒';
    dismiss.setAttribute('aria-label', focusedRoutine ? '取消專注' : '收起');
    if (focusedRoutine) {
      activeHabitBubbleItem = nowItem;
      document.getElementById('habitBubbleTitle').textContent = nowItem.text;
      document.getElementById('habitBubbleMeta').textContent = '正在做';
      container.style.display = 'flex';
      return;
    }

    const todayStr = getTodayDateStr();
    if (currentUserState.dismissedHabitBubbleDate === todayStr) {
      container.style.display = 'none';
      return;
    }

    if (nowItem) {
      container.style.display = 'none';
      return;
    }

    const routines = items.filter(it => it.isRoutine && !it.done
      && !isRoutineStopped(it) && !hasRoutineCompletionOnDate(it, todayStr));
    if (routines.length === 0) {
      container.style.display = 'none';
      return;
    }

    const now = new Date();
    const currentHour = now.getHours();
    const { energy, flow } = currentUserState;

    const matches = [];
    routines.forEach(r => {
      const trigger = r.routineTrigger || 'recharge';
      let matchScore = 0;
      let matchReason = '';

      if (trigger === 'recharge' && (energy === 'low' || flow === 'stuck')) {
        matchScore = 90;
        matchReason = '身心疲憊契合 · 休息轉換';
      } else if (trigger === 'high' && energy === 'high') {
        matchScore = 85;
        matchReason = '精力充沛契合 · 運動推進';
      } else if (trigger === 'evening' && currentHour >= 17) {
        matchScore = 80;
        matchReason = '傍晚時段契合 · 常規放鬆';
      } else if (trigger === 'any') {
        matchScore = 50;
        matchReason = '契合時段';
      }

      if (matchScore > 0) {
        matches.push({ item: r, score: matchScore, reason: matchReason });
      }
    });

    if (matches.length === 0) {
      container.style.display = 'none';
      return;
    }

    matches.sort((a, b) => b.score - a.score);
    const best = matches[0];
    activeHabitBubbleItem = best.item;

    const titleEl = document.getElementById('habitBubbleTitle');
    const metaEl = document.getElementById('habitBubbleMeta');
    if (titleEl) titleEl.textContent = best.item.text;
    if (metaEl) {
      if (best.item.routineCadence === 'weekly') {
        const count = getRoutineCompletionDatesForWeek(best.item).length;
        const target = best.item.weeklyTarget || 2;
        metaEl.textContent = `${best.reason} · 本週 ${count}/${target} 次`;
      } else {
        metaEl.textContent = `${best.reason} · 今日${best.item.done ? '已完成' : '待命'}`;
      }
    }
    container.style.display = 'flex';
  }

  // --- 任務屬性詳細設定視窗 (Task Properties Modal: 死線、習慣、預估時間) ---
  let editingPropertyItemId = null;

  function updateItemPropertyRoutineFields() {
    const isRoutine = document.getElementById('propTaskIsRoutine').checked;
    document.getElementById('propRoutineTriggerGroup').style.display = isRoutine ? 'block' : 'none';
    document.getElementById('propTaskParentGroup').style.display = isRoutine ? 'none' : 'block';
    document.getElementById('propTaskBucketGroup').style.display = isRoutine ? 'none' : 'block';
    document.getElementById('propTaskBucket').disabled = isRoutine || !!document.getElementById('propTaskParent').value;
  }

  function openItemPropertiesModal(itemId) {
    const item = items.find(it => it.id === itemId);
    if (!item) return;
    editingPropertyItemId = itemId;

    const modal = document.getElementById('modalItemProperties');
    const inputTitle = document.getElementById('propTaskText');
    const subTitle = document.getElementById('propTaskSubtitle');
    const inputDeadline = document.getElementById('propTaskDeadline');
    const selBucket = document.getElementById('propTaskBucket');
    const selParent = document.getElementById('propTaskParent');
    const parentHint = document.getElementById('propTaskParentHint');
    const relationHint = document.getElementById('propTaskRelationHint');
    const chkRoutine = document.getElementById('propTaskIsRoutine');
    const selTrigger = document.getElementById('propTaskRoutineTrigger');
    const selSize = document.getElementById('propTaskSize');

    if (inputTitle) inputTitle.value = item.text || '';
    if (subTitle) subTitle.textContent = item.text || '';
    if (inputDeadline) inputDeadline.value = item.deadline || '';
    const parent = item.parentId ? getParentItem(item) : null;
    if (parentHint) {
      parentHint.textContent = getSubtasks(item.id).length > 0
        ? '改為小任務時，原本的子任務會一併移到新的大任務下。'
        : '可附屬到另一個大任務；更換後會跟隨其工作桌時段。';
    }
    if (selParent) {
      selParent.textContent = '';
      const independentOption = document.createElement('option');
      independentOption.value = '';
      independentOption.textContent = item.parentId ? '改為獨立大任務' : '保持為獨立大任務';
      independentOption.selected = !item.parentId;
      selParent.appendChild(independentOption);
      // 所有工作桌都可作為主任務來源；唯一條件是尚未完成且本身不是子任務。
      const parentCandidates = items
        .filter(candidate => !candidate.isRoutine && !candidate.done && !candidate.parentId && candidate.id !== item.id)
        .sort((a, b) => String(a.text || '').localeCompare(String(b.text || '')));
      parentCandidates.forEach(candidate => {
          const option = document.createElement('option');
          option.value = candidate.id;
          option.textContent = candidate.text;
          if (candidate.id === item.parentId) option.selected = true;
          selParent.appendChild(option);
        });
      if (parentCandidates.length === 0 && !parent) {
        const emptyOption = document.createElement('option');
        emptyOption.value = '';
        emptyOption.textContent = '目前沒有其他未完成的大任務';
        emptyOption.disabled = true;
        selParent.appendChild(emptyOption);
      }
      // Android WebView 對動態 option 的 selected 屬性不穩定，最後明確指定目前值。
      selParent.value = parent && !parent.done ? parent.id : '';
      if (selParent.selectedIndex < 0) selParent.selectedIndex = 0;
      selParent.onchange = updateItemPropertyRoutineFields;
    }
    if (selBucket) {
      selBucket.value = item.isRoutine ? 'inbox' : ((parent || item).bucket || 'inbox');
    }
    if (relationHint) {
      relationHint.textContent = parent
        ? '子任務沿用主任務的時段與四象限。設為習慣後會移入習慣庫。'
        : '';
      relationHint.style.display = parent ? 'block' : 'none';
    }
    if (chkRoutine) chkRoutine.checked = !!item.isRoutine;
    document.getElementById('propRoutineEndDate').value = item.routineEndDate || '';
    updateItemPropertyRoutineFields();
    if (selTrigger) selTrigger.value = item.routineTrigger || 'recharge';
    if (selSize) selSize.value = item.size || 'micro';

    if (modal) modal.style.display = 'flex';
  }

  function closeItemPropertiesModal() {
    editingPropertyItemId = null;
    const modal = document.getElementById('modalItemProperties');
    if (modal) modal.style.display = 'none';
  }

  function saveItemProperties() {
    if (!editingPropertyItemId) return;
    const item = items.find(it => it.id === editingPropertyItemId);
    if (!item) {
      closeItemPropertiesModal();
      return;
    }

    const inputTitle = document.getElementById('propTaskText');
    const inputDeadline = document.getElementById('propTaskDeadline');
    const selBucket = document.getElementById('propTaskBucket');
    const selParent = document.getElementById('propTaskParent');
    const chkRoutine = document.getElementById('propTaskIsRoutine');
    const selTrigger = document.getElementById('propTaskRoutineTrigger');
    const selSize = document.getElementById('propTaskSize');
    const wasRoutine = item.isRoutine;
    const isRoutine = !!chkRoutine?.checked;
    const endDateInput = document.getElementById('propRoutineEndDate');
    const endDate = endDateInput.value;
    if (isRoutine && (endDateInput.validity.badInput || (endDate && !SyncEngine.isValidDateString(endDate)))) {
      showToast('請輸入有效的停止日期');
      return;
    }
    if (isRoutine && getSubtasks(item.id).length) {
      showToast('請先調整子任務的歸屬，再將此任務設為習慣');
      return;
    }

    const newText = inputTitle ? inputTitle.value.trim() : '';
    if (newText) {
      item.text = newText;
    }

    const newDeadline = inputDeadline ? inputDeadline.value.trim() : '';
    item.deadline = newDeadline || null;
    const oldParent = getParentItem(item);
    if (selParent) {
      const requestedParentId = isRoutine ? null : selParent.value || null;
      const requestedParent = requestedParentId
        ? items.find(candidate => candidate.id === requestedParentId && !candidate.isRoutine && !candidate.done && !candidate.parentId)
        : null;
      if (requestedParent && getSubtasks(item.id).length > 0) {
        // TaskDesk 僅呈現一層子任務：改掛時把既有子任務平鋪到新的主任務下。
        getSubtasks(item.id).forEach(child => {
          child.parentId = requestedParent.id;
          child.bucket = requestedParent.bucket;
          child.updatedAt = Date.now();
        });
      }
      item.parentId = requestedParent ? requestedParent.id : null;
    }
    const newParent = getParentItem(item);
    if (!newParent && selBucket && SyncEngine.ALLOWED_BUCKETS.has(selBucket.value)) {
      item.bucket = selBucket.value;
    }
    if (newParent) {
      item.bucket = newParent.bucket;
    }

    item.isRoutine = isRoutine;
    if (isRoutine !== !!wasRoutine) {
      item.done = false;
      item.doneAt = null;
      item.isNow = false;
    }
    setRoutineEndDate(item, isRoutine ? endDate : '');
    if (isRoutine) {
      item.routineTrigger = selTrigger ? selTrigger.value : 'recharge';
      if (!wasRoutine) item.routineCadence = 'daily';
      item.lastResetDate = null;
      item.lastResetWeek = null;
    } else {
      item.routineTrigger = null;
    }

    if (selSize) {
      item.size = selSize.value;
    }

    item.updatedAt = Date.now();
    reconcileParentCompletion(oldParent);
    if (!oldParent || oldParent.id !== (newParent && newParent.id)) reconcileParentCompletion(newParent);
    saveItems();
    renderAll();
    closeItemPropertiesModal();
    showToast(`已更新「${item.text}」屬性`);
  }

  // --- 每日習慣庫視窗管理 (Routines Management) ---
  function openRoutinesModal() {
    checkAndResetRoutines();
    renderRoutinesModal();
    const modal = document.getElementById('modalRoutines');
    if (modal) modal.style.display = 'flex';
  }

  function closeRoutinesModal() {
    const modal = document.getElementById('modalRoutines');
    if (modal) modal.style.display = 'none';
  }

  function renderRoutinesModal() {
    const listArea = document.getElementById('routineListArea');
    if (!listArea) return;
    listArea.innerHTML = '';

    const routines = items.filter(it => it.isRoutine && !it.parentId);
    if (routines.length === 0) {
      listArea.innerHTML = '<div class="empty-neutral">目前尚無每日習慣。可在上方輸入習慣（例如：核心拉筋、慢跑 30 分鐘、讀論文 1 篇）！</div>';
      return;
    }

    const triggerLabels = {
      recharge: '疲憊/卡關時浮出',
      high: '精力充沛時浮出',
      evening: '傍晚時浮出',
      any: '任意契合時段浮出'
    };

    routines.forEach(r => {
      const stopped = isRoutineStopped(r);
      const completedToday = hasRoutineCompletionOnDate(r, getTodayDateStr());
      const row = document.createElement('div');
      row.className = 'routine-item-row';

      const info = document.createElement('div');
      info.className = 'routine-item-info';

      const title = document.createElement('div');
      title.className = 'routine-item-title routine-item-title-editable';
      title.textContent = r.text;
      title.title = '點擊可修改習慣名稱';
      if (!stopped && r.done) {
        title.style.textDecoration = 'line-through';
        title.style.opacity = '0.55';
      }
      title.addEventListener('click', () => {
        const newName = prompt('修改習慣名稱：', r.text);
        if (newName && newName.trim() && newName.trim() !== r.text) {
          r.text = newName.trim();
          r.updatedAt = Date.now();
          saveItems();
          renderRoutinesModal();
          renderAll();
          showToast(`已更新習慣名稱為「${r.text}」`);
        }
      });

      const meta = document.createElement('div');
      meta.className = 'routine-item-meta';

      // 頻率週期選擇
      const selectCadence = document.createElement('select');
      selectCadence.className = 'routine-select-inline';
      selectCadence.title = '切換此習慣頻率週期';
      const cadenceOptions = [
        { val: 'daily', label: '每日 1 次' },
        { val: 'weekly_1', label: '每週 1 次' },
        { val: 'weekly_2', label: '每週 2 次' },
        { val: 'weekly_3', label: '每週 3 次' },
        { val: 'weekly_4', label: '每週 4 次' },
        { val: 'weekly_5', label: '每週 5 次' },
        { val: 'weekly_6', label: '每週 6 次' },
        { val: 'weekly_7', label: '每週 7 次' }
      ];
      const currentCadenceVal = (r.routineCadence === 'weekly') ? `weekly_${r.weeklyTarget || 2}` : 'daily';
      cadenceOptions.forEach(opt => {
        const opEl = document.createElement('option');
        opEl.value = opt.val;
        opEl.textContent = opt.label;
        if (opt.val === currentCadenceVal) opEl.selected = true;
        selectCadence.appendChild(opEl);
      });
      selectCadence.addEventListener('change', (e) => {
        const val = e.target.value;
        if (val === 'daily') {
          r.routineCadence = 'daily';
          r.lastResetDate = null;
        } else if (val.startsWith('weekly_')) {
          r.routineCadence = 'weekly';
          r.weeklyTarget = parseInt(val.split('_')[1], 10) || 2;
          r.lastResetWeek = null;
        }
        r.updatedAt = Date.now();
        saveItems();
        renderAll();
        renderRoutinesModal();
        showToast(`已調整「${r.text}」頻率`);
      });

      // 推薦時機選擇
      const selectTrigger = document.createElement('select');
      selectTrigger.className = 'routine-select-inline';
      selectTrigger.title = '切換此習慣的推薦浮出時機';
      const triggerOptions = [
        { val: 'recharge', label: '疲憊/卡關時' },
        { val: 'high', label: '精力充沛時' },
        { val: 'evening', label: '傍晚日常' },
        { val: 'any', label: '任意時段' }
      ];
      triggerOptions.forEach(opt => {
        const opEl = document.createElement('option');
        opEl.value = opt.val;
        opEl.textContent = opt.label;
        if ((r.routineTrigger || 'recharge') === opt.val) opEl.selected = true;
        selectTrigger.appendChild(opEl);
      });
      selectTrigger.addEventListener('change', (e) => {
        r.routineTrigger = e.target.value;
        r.updatedAt = Date.now();
        saveItems();
        renderAll();
        showToast(`已將「${r.text}」推薦時機調整為：${triggerLabels[r.routineTrigger] || '任意時段'}`);
      });

      const endLabel = document.createElement('label');
      endLabel.textContent = '停止日期 ';
      const endInput = document.createElement('input');
      endInput.type = 'date';
      endInput.className = 'routine-select-inline';
      endInput.value = r.routineEndDate || '';
      endInput.title = '這天仍可打卡，隔天停止重複。清空可繼續重複。';
      endInput.addEventListener('change', () => {
        if (endInput.validity.badInput || (endInput.value && !SyncEngine.isValidDateString(endInput.value))) {
          endInput.value = r.routineEndDate || '';
          showToast('請輸入有效的停止日期');
          return;
        }
        setRoutineEndDate(r, endInput.value);
        saveItems();
        renderAll();
        renderRoutinesModal();
      });
      endLabel.appendChild(endInput);

      const statusSpan = document.createElement('span');
      const dates = getRoutineCompletionDatesForWeek(r);
      const count = r.routineCadence === 'weekly' ? `${dates.length}/${r.weeklyTarget || 2}` : dates.length;
      const dayLabels = dates.map(date => new Date(`${date}T12:00:00`).toLocaleDateString('zh-TW', { weekday: 'short' }));
      const status = stopped ? '已停止' : (completedToday ? '今日已打卡' : '今日尚未打卡');
      statusSpan.textContent = `${status} · 本週 ${count} 次${dayLabels.length ? `（${dayLabels.join('、')}）` : ''}`;

      meta.appendChild(selectCadence);
      meta.appendChild(selectTrigger);
      meta.appendChild(endLabel);
      meta.appendChild(statusSpan);

      info.appendChild(title);
      info.appendChild(meta);

      const actions = document.createElement('div');
      actions.className = 'routine-item-actions';

      const btnToggle = document.createElement('button');
      btnToggle.className = 'btn-triage';
      btnToggle.disabled = stopped || (r.routineCadence === 'weekly' && completedToday);
      if (r.routineCadence === 'weekly') {
        btnToggle.textContent = '+1 完成';
        btnToggle.addEventListener('click', () => {
          if (isRoutineStopped(r)) return;
          const todayStr = getTodayDateStr();
          if (hasRoutineCompletionOnDate(r, todayStr)) {
            showToast(`「${r.text}」今天已記錄，明天可以再累積一次`);
            return;
          }
          const count = updateRoutineCompletion(r, true, todayStr);
          r.updatedAt = Date.now();
          saveItems();
          renderRoutinesModal();
          renderAll();
          const target = r.weeklyTarget || 2;
          showToast(`「${r.text}」本週 ${count}/${target}${count > target ? ' · 超額推進' : ''}`);
        });
      } else {
        btnToggle.textContent = completedToday ? '取消今日打卡' : '完成';
        btnToggle.addEventListener('click', () => {
          if (isRoutineStopped(r)) return;
          const completed = !hasRoutineCompletionOnDate(r, getTodayDateStr());
          updateRoutineCompletion(r, completed);
          r.updatedAt = Date.now();
          saveItems();
          renderRoutinesModal();
          renderAll();
          showToast(completed ? `今日「${r.text}」已完成！足跡已記錄` : `已取消今天「${r.text}」的完成紀錄`);
        });
      }

      const btnDoNow = document.createElement('button');
      btnDoNow.className = 'btn-triage';
      btnDoNow.textContent = r.isNow ? '取消專注' : '現在做';
      btnDoNow.disabled = stopped || (!r.isNow && (r.done || completedToday));
      btnDoNow.addEventListener('click', () => {
        if (r.isNow) {
          toggleItemNow(r.id);
          renderRoutinesModal();
          return;
        }
        if (isRoutineStopped(r)) return;
        closeRoutinesModal();
        setAsNow(r.id);
        showToast(`已將習慣「${r.text}」設為現在！`);
      });

      const btnDel = document.createElement('button');
      btnDel.className = 'btn-delete-subtask';
      btnDel.innerHTML = '&times;';
      btnDel.title = '刪除此習慣';
      btnDel.addEventListener('click', () => {
        if (confirm(`確定要刪除習慣「${r.text}」嗎？`)) {
          deleteItem(r.id);
          renderRoutinesModal();
          renderAll();
        }
      });

      actions.appendChild(btnToggle);
      actions.appendChild(btnDoNow);
      actions.appendChild(btnDel);

      row.appendChild(info);
      row.appendChild(actions);
      listArea.appendChild(row);
    });
  }

  function addRoutine(text, trigger = 'recharge', cadence = 'daily', weeklyTarget = 2, endDate = '') {
    if (!text || !text.trim()) return;
    const item = {
      id: generateId(),
      text: text.trim(),
      size: 'micro',
      bucket: 'routine',
      isNow: false,
      done: false,
      doneAt: null,
      createdAt: Date.now(),
      updatedAt: Date.now(),
      typeId: guessTypeByKeywords(text.trim()) || 'physical',
      typeSource: 'rule',
      parentId: null,
      aiGenerated: false,
      manualQuadrant: null,
      quadrant: 'q2',
      deadline: null,
      isRoutine: true,
      routineTrigger: trigger,
      routineCadence: cadence,
      weeklyTarget: cadence === 'weekly' ? Math.max(1, Math.min(7, weeklyTarget)) : 2,
      weeklyCompletedDates: [],
      routineCompletions: [],
      lastResetDate: getTodayDateStr(),
      lastResetWeek: getWeekKey(new Date())
    };
    setRoutineEndDate(item, endDate);
    items.push(item);
    saveItems();
    renderRoutinesModal();
    renderAll();
    const cadenceDesc = cadence === 'weekly' ? `每週 ${item.weeklyTarget} 次` : '每日習慣';
    showToast(`已新增習慣「${item.text}」（${cadenceDesc}）！`);
  }

  // --- 完成紀錄 Modal 渲染 ---
  function renderHistoryModal() {
    const listArea = document.getElementById('historyListArea');
    if (!listArea) return;
    listArea.innerHTML = '';

    const completedItems = getCompletedRootTasks();
    if (completedItems.length === 0) {
      const emptyMsg = document.createElement('div');
      emptyMsg.className = 'empty-neutral';
      emptyMsg.textContent = '目前尚無完成紀錄。完成的項目會按週分類記錄於此。';
      listArea.appendChild(emptyMsg);
      return;
    }

    // 按週分組
    const groups = {};
    completedItems.forEach(it => {
      const key = it.doneAt ? getWeekKey(new Date(it.doneAt)) : '未知週別';
      if (!groups[key]) groups[key] = [];
      groups[key].push(it);
    });

    const sortedWeeks = Object.keys(groups).sort().reverse();

    sortedWeeks.forEach(weekKey => {
      const groupCard = document.createElement('div');
      groupCard.className = 'consult-card';

      const header = document.createElement('div');
      header.style.display = 'flex';
      header.style.justifyContent = 'space-between';
      header.style.alignItems = 'center';

      const title = document.createElement('div');
      title.className = 'consult-task-title';
      title.textContent = weekKey === '未知週別' ? '過去紀錄' : `${weekKey} (${getWeekDateRangeStr(weekKey)})`;

      const countBadge = document.createElement('span');
      countBadge.className = 'folder-badge';
      countBadge.textContent = `完成 ${groups[weekKey].length} 件`;

      header.appendChild(title);
      header.appendChild(countBadge);
      groupCard.appendChild(header);

      const itemsList = document.createElement('div');
      itemsList.style.display = 'flex';
      itemsList.style.flexDirection = 'column';
      itemsList.style.gap = '6px';
      itemsList.style.marginTop = '8px';

      groups[weekKey].forEach(item => {
        const row = document.createElement('div');
        row.style.display = 'flex';
        row.style.alignItems = 'center';
        row.style.justifyContent = 'space-between';
        row.style.fontSize = '0.85rem';

        const nameSpan = document.createElement('span');
        nameSpan.textContent = item.text;
        nameSpan.style.textDecoration = 'line-through';
        nameSpan.style.color = 'var(--text-muted)';

        const actWrap = document.createElement('div');
        actWrap.style.display = 'flex';
        actWrap.style.gap = '6px';

        const btnRestore = document.createElement('button');
        btnRestore.className = 'btn-triage';
        btnRestore.textContent = '復原';
        btnRestore.addEventListener('click', () => {
          toggleItemDone(item.id, false);
          renderHistoryModal();
        });

        const btnDel = document.createElement('button');
        btnDel.className = 'btn-delete-subtask';
        btnDel.innerHTML = '&times;';
        btnDel.title = '刪除此紀錄';
        btnDel.addEventListener('click', () => {
          deleteItem(item.id);
          renderHistoryModal();
        });

        actWrap.appendChild(btnRestore);
        actWrap.appendChild(btnDel);
        row.appendChild(nameSpan);
        row.appendChild(actWrap);
        itemsList.appendChild(row);
      });

      groupCard.appendChild(itemsList);
      listArea.appendChild(groupCard);
    });
  }

  // --- 歷史檔案卡片元素建構 ---
  function createHistoryCardElement(item) {
    const card = document.createElement('div');
    card.className = 'task-card is-done';
    card.dataset.cardId = item.id;
    card.style.opacity = '0.88';
    card.style.borderColor = 'rgba(255, 255, 255, 0.08)';

    const mainRow = document.createElement('div');
    mainRow.className = 'card-main-row';

    const check = document.createElement('input');
    check.type = 'checkbox';
    check.className = 'card-check';
    check.checked = true;
    check.title = '取消勾選可復原回工作桌';
    check.addEventListener('change', () => {
      toggleItemDone(item.id, false);
      showToast(`已將「${item.text}」復原回工作桌`);
    });

    const body = document.createElement('div');
    body.className = 'card-body';

    const textEl = document.createElement('div');
    textEl.className = 'card-text';
    textEl.style.textDecoration = 'line-through';
    textEl.style.color = 'var(--text-muted)';
    textEl.textContent = item.text;

    const metaRow = document.createElement('div');
    metaRow.className = 'card-meta-row';

    // 完成時間 Chip
    const timeChip = document.createElement('span');
    timeChip.className = 'chip';
    const doneDate = item.doneAt ? new Date(item.doneAt) : null;
    const timeStr = doneDate ? `${doneDate.getMonth() + 1}/${doneDate.getDate()} ${String(doneDate.getHours()).padStart(2, '0')}:${String(doneDate.getMinutes()).padStart(2, '0')} 完成` : '已完成';
    timeChip.textContent = timeStr;
    timeChip.style.color = 'var(--accent-secondary)';
    metaRow.appendChild(timeChip);

    // 尺寸 Chip
    const itemSize = item.size || guessSize(item.text, item.typeId);
    const sizeChip = document.createElement('span');
    sizeChip.className = `chip chip-size chip-size-${itemSize}`;
    const sizeMap = { micro: '試水溫 5-10m', small: '小 15-30m', medium: '中 1-2h', large: '大 2h+' };
    sizeChip.textContent = sizeMap[itemSize] || '小';
    metaRow.appendChild(sizeChip);

    // 原始分堆來源標籤
    const bucketChip = document.createElement('span');
    bucketChip.className = 'chip';
    const bucketMap = { today: '今日', week: '這週', inbox: '收集箱', keep: '保溫', release: '放生' };
    bucketChip.textContent = bucketMap[item.bucket] || '工作桌';
    metaRow.appendChild(bucketChip);

    body.appendChild(textEl);
    body.appendChild(metaRow);
    mainRow.appendChild(check);
    mainRow.appendChild(body);
    card.appendChild(mainRow);

    const completedChildren = items
      .filter(child => child.parentId === item.id && child.done && !child.isRoutine)
      .sort((a, b) => (b.doneAt || b.updatedAt || 0) - (a.doneAt || a.updatedAt || 0));
    if (completedChildren.length) {
      const children = document.createElement('details');
      children.className = 'history-card-children';
      const summary = document.createElement('summary');
      summary.textContent = `查看 ${completedChildren.length} 個已完成子任務`;
      children.appendChild(summary);
      completedChildren.forEach(child => {
        const row = document.createElement('div');
        row.className = 'history-card-child-row';
        const childName = document.createElement('span');
        childName.textContent = child.text;
        const childTime = document.createElement('button');
        childTime.type = 'button';
        childTime.className = 'history-time-edit';
        childTime.title = '調整子任務完成時間';
        childTime.textContent = child.doneAt ? `${formatHistoryTime(child.doneAt)} 完成` : '已完成';
        childTime.addEventListener('click', () => openCompletionTimeEditor(child.id));
        row.append(childName, childTime);
        children.appendChild(row);
      });
      card.appendChild(children);
    }

    // 操作按鈕行
    const actionsRow = document.createElement('div');
    actionsRow.className = 'card-actions-row';

    const triageBtns = document.createElement('div');
    triageBtns.className = 'card-triage-btns';

    const btnRestoreToday = document.createElement('button');
    btnRestoreToday.className = 'btn-triage';
    btnRestoreToday.textContent = '回今日';
    btnRestoreToday.title = '復原至今日工作桌';
    btnRestoreToday.addEventListener('click', () => {
      item.done = false;
      item.doneAt = null;
      item.bucket = 'today';
      item.updatedAt = Date.now();
      saveItems();
      renderAll();
      showToast(`已將「${item.text}」復原至今日工作桌`);
    });
    triageBtns.appendChild(btnRestoreToday);

    const btnRestoreWeek = document.createElement('button');
    btnRestoreWeek.className = 'btn-triage';
    btnRestoreWeek.textContent = '回這週';
    btnRestoreWeek.title = '復原至這週工作桌';
    btnRestoreWeek.addEventListener('click', () => {
      item.done = false;
      item.doneAt = null;
      item.bucket = 'week';
      item.updatedAt = Date.now();
      saveItems();
      renderAll();
      showToast(`已將「${item.text}」復原至這週工作桌`);
    });
    triageBtns.appendChild(btnRestoreWeek);

    const btnEditCompletionTime = document.createElement('button');
    btnEditCompletionTime.type = 'button';
    btnEditCompletionTime.className = 'btn-triage';
    btnEditCompletionTime.textContent = '調整完成時間';
    btnEditCompletionTime.addEventListener('click', () => openCompletionTimeEditor(item.id));
    triageBtns.appendChild(btnEditCompletionTime);

    const btnDel = document.createElement('button');
    btnDel.className = 'btn-delete-card';
    btnDel.textContent = '刪除此紀錄';
    btnDel.addEventListener('click', () => {
      if (confirm(`確定要永久刪除「${item.text}」的紀錄嗎？`)) {
        deleteItem(item.id);
        showToast('已從歷史檔案中刪除');
      }
    });

    actionsRow.appendChild(triageBtns);
    actionsRow.appendChild(btnDel);
    card.appendChild(actionsRow);

    return card;
  }

  // --- 歷史檔案庫渲染 ---
  function renderHistoryArchive() {
    const listEl = document.getElementById('historyArchiveCardList');
    const badgeEl = document.getElementById('historyCountBadge');
    if (!listEl) return;

    listEl.innerHTML = '';
    const completedItems = getCompletedRootTasks();
    if (badgeEl) badgeEl.textContent = completedItems.length;

    if (completedItems.length === 0) {
      const emptyMsg = document.createElement('div');
      emptyMsg.className = 'empty-neutral';
      emptyMsg.textContent = '歷史檔案庫目前是空的。當在今日或這週勾選完成任務時，會自動歸檔於此，不直接刪除。';
      listEl.appendChild(emptyMsg);
      return;
    }

    // 依完成時間排序（最新完成的在最前）
    completedItems.sort((a, b) => (b.doneAt || b.updatedAt || 0) - (a.doneAt || a.updatedAt || 0));

    completedItems.forEach(item => {
      listEl.appendChild(createHistoryCardElement(item));
    });
  }

  // 匯出歷史封存檔案為 Markdown
  function exportHistoryMarkdown() {
    const completedItems = getCompletedRootTasks();
    if (completedItems.length === 0) {
      showToast('目前尚無完成任務可供匯出');
      return;
    }

    const groups = {};
    completedItems.forEach(it => {
      const key = it.doneAt ? getWeekKey(new Date(it.doneAt)) : '未知週別';
      if (!groups[key]) groups[key] = [];
      groups[key].push(it);
    });

    const now = new Date();
    const dateStr = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;

    let md = `# Task Desk - 歷史完成任務封存檔案\n`;
    md += `*匯出時間：${now.toLocaleString()}*\n`;
    md += `*總完成件數：${completedItems.length} 件*\n\n---\n\n`;

    const sortedWeeks = Object.keys(groups).sort().reverse();
    sortedWeeks.forEach(weekKey => {
      const range = weekKey === '未知週別' ? '' : ` (${getWeekDateRangeStr(weekKey)})`;
      md += `## ${weekKey}${range} - 完成 ${groups[weekKey].length} 件\n\n`;
      groups[weekKey].forEach(it => {
        const doneTime = it.doneAt ? new Date(it.doneAt).toLocaleString() : '未知時間';
        const size = it.size || guessSize(it.text, it.typeId);
        const sizeMap = { small: '小 15-30m', medium: '中 1-2h', large: '大 2h+' };
        const typeObj = getTypeById(it.typeId);
        const typeName = typeObj ? typeObj.name : '未分類';
        md += `- [x] **${it.text}**\n  - 尺寸：${sizeMap[size] || size} | 類型：${typeName} | 完成時間：${doneTime}\n`;
      });
      md += `\n`;
    });

    const blob = new Blob([md], { type: 'text/markdown;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `TaskDesk-History-${dateStr}.md`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
    showToast(`已匯出 Markdown 歷史檔案 (${completedItems.length} 件)`);
  }

  // 匯出歷史封存檔案為 JSON
  function exportHistoryJson() {
    const completedItems = getCompletedRootTasks();
    if (completedItems.length === 0) {
      showToast('目前尚無完成任務可供匯出');
      return;
    }

    const now = new Date();
    const dateStr = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;

    const data = {
      app: 'Task Desk',
      type: 'completed-tasks-archive',
      exportedAt: Date.now(),
      totalCount: completedItems.length,
      tasks: completedItems
    };

    const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `TaskDesk-History-${dateStr}.json`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
    showToast(`已匯出 JSON 歷史檔案 (${completedItems.length} 件)`);
  }

  // --- 狀態諮詢介面互動 ---
  function openConsultModal() {
    consultState.turnsRemaining = 5;
    consultState.chatHistory = [];

    // 重設回點選表單狀態
    const formArea = document.getElementById('consultFormArea');
    const resultArea = document.getElementById('consultResultArea');
    const footer = document.getElementById('consultFooter');
    const modal = document.getElementById('modalConsult');

    if (formArea) formArea.style.display = 'block';
    if (resultArea) resultArea.style.display = 'none';
    if (footer) footer.style.display = 'flex';
    if (modal) modal.style.display = 'flex';
  }

  async function executeConsultation() {
    const userState = {
      place: consultState.selectedPlace,
      body: consultState.selectedBody,
      mind: consultState.selectedMind,
      time: parseInt(consultState.selectedTime, 10),
      later: consultState.selectedLater
    };

    const candidates = getConsultCandidates(userState);
    consultState.candidates = candidates;

    const formArea = document.getElementById('consultFormArea');
    const resultArea = document.getElementById('consultResultArea');
    const footer = document.getElementById('consultFooter');

    if (formArea) formArea.style.display = 'none';
    if (footer) footer.style.display = 'none';
    if (resultArea) {
      resultArea.style.display = 'flex';
      resultArea.innerHTML = '<div class="empty-neutral">正在依條件評估適合的選項…</div>';
    }

    // 若完全沒有符合的項目
    if (candidates.length === 0) {
      resultArea.innerHTML = '';
      const noMatchCard = document.createElement('div');
      noMatchCard.className = 'consult-card';

      const titleEl = document.createElement('div');
      titleEl.className = 'consult-task-title';
      titleEl.textContent = '目前狀態下沒有符合的項目';

      const reasonEl = document.createElement('div');
      reasonEl.className = 'consult-reason';
      reasonEl.textContent = '根據您選擇的地點、時間與體力精神，目前「這週」清單中沒有完全相符的任務。保持中性，不勉強進行。';

      const actionsEl = document.createElement('div');
      actionsEl.className = 'consult-card-actions';
      actionsEl.style.marginTop = '10px';

      const btnRandom = document.createElement('button');
      btnRandom.id = 'btnConsultRandomPick';
      btnRandom.className = 'btn-secondary';
      btnRandom.textContent = '隨機挑一件（零力氣備案）';

      const btnClose = document.createElement('button');
      btnClose.id = 'btnConsultCloseNone';
      btnClose.className = 'btn-secondary';
      btnClose.textContent = '關閉';

      actionsEl.appendChild(btnRandom);
      actionsEl.appendChild(btnClose);
      noMatchCard.appendChild(titleEl);
      noMatchCard.appendChild(reasonEl);
      noMatchCard.appendChild(actionsEl);
      resultArea.appendChild(noMatchCard);

      document.getElementById('btnConsultCloseNone').addEventListener('click', () => {
        document.getElementById('modalConsult').style.display = 'none';
      });

      document.getElementById('btnConsultRandomPick').addEventListener('click', () => {
        pickRandomWeekItem();
      });
      return;
    }

    // 符合項目存在：直接使用本機規則客觀推薦前 2 件
    const topPicks = candidates.slice(0, 2);
    const recommendations = topPicks.map(entry => ({
      entry,
      reason: '符合您目前設定的地點、可用時間與精神體力條件。'
    }));

    renderConsultResults(recommendations);
  }

  function pickRandomWeekItem() {
    const uncompletedActive = items.filter(it => {
      if (it.done || (it.bucket !== 'today' && it.bucket !== 'week')) return false;
      if (!it.parentId) return true;
      const parent = getParentItem(it);
      return !!parent && !parent.done;
    });
    if (uncompletedActive.length === 0) {
      showToast('目前「今日」或「這週」沒有未完成項目');
      document.getElementById('modalConsult').style.display = 'none';
      return;
    }
    const chosen = uncompletedActive[Math.floor(Math.random() * uncompletedActive.length)];
    toggleItemNow(chosen.id);
    showToast(`已隨機將「${chosen.text}」設為「現在」`);
    document.getElementById('modalConsult').style.display = 'none';
  }

  function renderConsultResults(recommendations) {
    const resultArea = document.getElementById('consultResultArea');
    resultArea.innerHTML = '';

    const titleEl = document.createElement('div');
    titleEl.className = 'consult-label';
    titleEl.textContent = '建議選項（只提供參考，由您決定）：';
    resultArea.appendChild(titleEl);

    recommendations.forEach(rec => {
      const card = document.createElement('div');
      card.className = 'consult-card';

      const taskTitle = document.createElement('div');
      taskTitle.className = 'consult-task-title';
      taskTitle.textContent = rec.entry.displayText;

      if (rec.entry.recommendationTag) {
        const tag = document.createElement('span');
        tag.className = 'chip chip-subtask';
        tag.textContent = rec.entry.recommendationTag;
        taskTitle.appendChild(document.createTextNode(' '));
        taskTitle.appendChild(tag);
      }

      const reason = document.createElement('div');
      reason.className = 'consult-reason';
      reason.textContent = rec.reason;

      const actions = document.createElement('div');
      actions.className = 'consult-card-actions';

      const btnAdopt = document.createElement('button');
      btnAdopt.className = 'btn-primary';
      btnAdopt.textContent = '採用（標為現在）';
      btnAdopt.addEventListener('click', () => {
        toggleItemNow(rec.entry.id);
        showToast(`已將「${rec.entry.itemRef.text}」設為「現在」`);
        document.getElementById('modalConsult').style.display = 'none';
      });

      actions.appendChild(btnAdopt);
      card.appendChild(taskTitle);
      card.appendChild(reason);
      card.appendChild(actions);
      resultArea.appendChild(card);
    });

    // 底部全域按鈕：都不要 / 隨機挑一件
    const bottomBar = document.createElement('div');
    bottomBar.className = 'consult-card-actions';
    bottomBar.style.marginTop = '10px';

    const btnRandom = document.createElement('button');
    btnRandom.className = 'btn-secondary';
    btnRandom.textContent = '隨機挑一件（離線備案）';
    btnRandom.addEventListener('click', () => pickRandomWeekItem());

    const btnDismiss = document.createElement('button');
    btnDismiss.className = 'btn-secondary';
    btnDismiss.textContent = '都不要';
    btnDismiss.addEventListener('click', () => {
      document.getElementById('modalConsult').style.display = 'none';
    });

    bottomBar.appendChild(btnRandom);
    bottomBar.appendChild(btnDismiss);
    resultArea.appendChild(bottomBar);
  }

  // --- 資料匯出與匯入 ---
  function exportBackupJson() {
    const portableSettings = SyncEngine.getPortableSettings(settings);
    const payload = {
      app: 'Task Desk',
      version: 4,
      exportedAt: new Date().toISOString(),
      items: items,
      projects: projects,
      tombstones: tombstones,
      focusSessions: getFocusSessions(),
      settings: portableSettings
    };

    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const dateStr = new Date().toISOString().split('T')[0];
    const a = document.createElement('a');
    a.href = url;
    a.download = `taskdesk-backup-${dateStr}.json`;
    a.click();
    URL.revokeObjectURL(url);
    showToast('備份 JSON 匯出完成');
  }

  function importBackupJson(file) {
    const reader = new FileReader();
    reader.onload = (e) => {
      try {
        const data = JSON.parse(e.target.result);
        if (data && Array.isArray(data.items)) {
          items = SyncEngine.sanitizeItems(data.items);
          projects = SyncEngine.sanitizeProjects(data.projects || []);
          if (data.tombstones) {
            tombstones = SyncEngine.sanitizeTombstones(data.tombstones);
          }
          if (data.settings) {
            const cleanSettings = SyncEngine.sanitizeSettings(data.settings);
            if (cleanSettings) {
              settings = Object.assign({}, settings, cleanSettings);
              saveSettings();
              applyTheme(settings.theme);
            }
          }
          if (Array.isArray(data.focusSessions)) {
            saveFocusSessions(data.focusSessions);
          }
          saveItems();
          saveProjects();
          renderAll();
          showToast(`成功還原備份（共 ${items.length} 筆資料）`);
          document.getElementById('modalSettings').style.display = 'none';
        } else {
          showToast('匯入檔案格式不正確');
        }
      } catch (err) {
        showToast('無法解析此 JSON 備份檔');
      }
    };
    reader.readAsText(file);
  }

  // --- 跨裝置手動同步 (GitHub Gist & Direct Sync Code) ---
  const SYNC_UNDO_SNAPSHOT_KEY = 'taskdesk-last-sync-snapshot';

  function createPortableDataPayload() {
    return {
      app: 'Task Desk',
      version: 4,
      syncedAt: Date.now(),
      items: items,
      projects: projects,
      tombstones: tombstones,
      focusSessions: getFocusSessions(),
      settings: SyncEngine.getPortableSettings(settings)
    };
  }

  function mergeRemoteFocusSessions(remoteSessions) {
    const mergedSessions = SyncEngine.mergeFocusSessions(getFocusSessions(), remoteSessions);
    saveFocusSessions(mergedSessions);
    return mergedSessions;
  }

  function createSyncUndoSnapshot() {
    try {
      localStorage.setItem(SYNC_UNDO_SNAPSHOT_KEY, JSON.stringify({
        savedAt: Date.now(),
        items: items,
        projects: projects,
        tombstones: tombstones,
        focusSessions: getFocusSessions(),
        settings: SyncEngine.getPortableSettings(settings)
      }));
    } catch (err) {
      console.error('無法建立同步復原快照', err);
    }
  }

  function restoreLastSyncSnapshot() {
    try {
      const raw = localStorage.getItem(SYNC_UNDO_SNAPSHOT_KEY);
      if (!raw) {
        showToast('目前沒有可復原的同步快照');
        return;
      }
      const snapshot = JSON.parse(raw);
      if (!snapshot || !Array.isArray(snapshot.items)) {
        throw new Error('同步快照格式不正確');
      }
      items = SyncEngine.sanitizeItems(snapshot.items);
      projects = SyncEngine.sanitizeProjects(snapshot.projects || []);
      tombstones = SyncEngine.sanitizeTombstones(snapshot.tombstones);
      saveFocusSessions(snapshot.focusSessions || []);
      const cleanSettings = SyncEngine.getPortableSettings(snapshot.settings);
      if (cleanSettings) settings = Object.assign({}, settings, cleanSettings);
      saveItems();
      saveProjects();
      saveSettings();
      applyTheme(settings.theme);
      applySafeTop(settings.safeTop);
      renderAll();
      showToast(`已復原同步前狀態（${items.length} 筆任務）`);
    } catch (err) {
      console.error(err);
      showToast('同步快照無法復原');
    }
  }

  function updateSyncModalStatus() {
    const badge = document.getElementById('syncStatusBadge');
    const timeText = document.getElementById('syncLastTimeText');
    const tokenInput = document.getElementById('syncGithubToken');
    const gistIdInput = document.getElementById('syncGistId');
    const configBody = document.getElementById('syncConfigBody');
    const configChevron = document.getElementById('syncConfigChevron');
    const gistLinkRow = document.getElementById('syncGistLinkRow');
    const gistLink = document.getElementById('syncGistLink');
    const localCountText = document.getElementById('syncLocalCountText');

    if (tokenInput) tokenInput.value = syncConfig.githubToken || '';
    if (gistIdInput) gistIdInput.value = syncConfig.gistId || '';
    if (localCountText) localCountText.textContent = `${items.length} 筆`;

    if (badge) {
      if (syncConfig.githubToken && syncConfig.gistId) {
        badge.textContent = '已連接 Gist (雙向同步就緒)';
        badge.style.color = 'var(--accent-primary)';
        badge.style.borderColor = 'var(--accent-primary)';
      } else if (syncConfig.githubToken) {
        badge.textContent = '已填 Token (首次同步將自動綁定)';
        badge.style.color = 'var(--accent-secondary)';
        badge.style.borderColor = 'var(--accent-secondary)';
      } else {
        badge.textContent = '尚未設定 Token';
        badge.style.color = 'var(--meta-text)';
        badge.style.borderColor = 'var(--border-light)';
        // 若尚未設定 Token，預設自動展開連線設定供使用者輸入
        if (configBody && (!configBody.style.display || configBody.style.display === 'none')) {
          configBody.style.display = 'flex';
          if (configChevron) configChevron.style.transform = 'rotate(180deg)';
        }
      }
    }

    if (gistLinkRow && gistLink) {
      if (syncConfig.gistId) {
        gistLink.href = `https://gist.github.com/${syncConfig.gistId}`;
        gistLinkRow.style.display = 'block';
      } else {
        gistLinkRow.style.display = 'none';
      }
    }

    if (timeText) {
      if (syncConfig.lastSyncTime) {
        const d = new Date(syncConfig.lastSyncTime);
        const pad = (n) => String(n).padStart(2, '0');
        const formatted = `${d.getFullYear()}/${pad(d.getMonth() + 1)}/${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
        timeText.textContent = `最後同步：${formatted}`;
      } else {
        timeText.textContent = '最後同步：尚無紀錄';
      }
    }
  }

  // 檢查雲端 Gist 上的目前任務筆數與狀態
  async function checkRemoteGistStatus(showToastMsg = false) {
    const remoteCountText = document.getElementById('syncRemoteCountText');
    const token = syncConfig.githubToken ? syncConfig.githubToken.trim() : '';
    let gistId = syncConfig.gistId ? syncConfig.gistId.trim() : '';

    if (!token) {
      if (remoteCountText) remoteCountText.textContent = '雲端 Gist：尚未設定 Token';
      return;
    }

    if (!gistId) {
      gistId = await findUserExistingGist(token);
      if (gistId) {
        syncConfig.gistId = gistId;
        saveSyncConfig();
        updateSyncModalStatus();
      }
    }

    if (!gistId) {
      if (remoteCountText) remoteCountText.textContent = '雲端 Gist：尚未建立備份檔';
      if (showToastMsg) showToast('您的 GitHub 帳號尚未建立 Task Desk Gist，初次使用請點「智慧雙向合併」！');
      return;
    }

    if (remoteCountText) remoteCountText.textContent = '雲端 Gist：正在讀取…';

    try {
      const resp = await fetch(`https://api.github.com/gists/${gistId}`, {
        headers: {
          'Authorization': `token ${token}`,
          'Accept': 'application/vnd.github.v3+json'
        }
      });
      if (!resp.ok) {
        if (remoteCountText) remoteCountText.textContent = `雲端 Gist：讀取失敗 (${resp.status})`;
        return;
      }
      const data = await resp.json();
      const fileData = data.files && data.files['taskdesk-sync.json'];
      if (!fileData || !fileData.content) {
        if (remoteCountText) remoteCountText.textContent = '雲端 Gist：無同步檔案';
        return;
      }
      const remotePayload = JSON.parse(fileData.content);
      const count = Array.isArray(remotePayload.items) ? remotePayload.items.length : 0;
      const deletedCount = remotePayload.tombstones && typeof remotePayload.tombstones === 'object'
        ? Object.keys(remotePayload.tombstones).length
        : 0;
      const syncTimeStr = remotePayload.syncedAt ? new Date(remotePayload.syncedAt).toLocaleTimeString() : '未知';
      if (remoteCountText) {
        remoteCountText.textContent = `雲端 Gist：共 ${count} 筆任務 (${syncTimeStr})`;
      }
      const deletedCountText = document.getElementById('syncDeletedCountText');
      if (deletedCountText) deletedCountText.textContent = `雲端刪除記錄：${deletedCount} 筆`;
      if (showToastMsg) {
        showToast(`雲端 Gist 目前儲存了 ${count} 筆任務`);
      }
    } catch (e) {
      if (remoteCountText) remoteCountText.textContent = '雲端 Gist：連線失敗，請檢查網路';
    }
  }

  // 檢查並預備 Gist 授權設定（自動從輸入框讀取、檢核 Token 格式）
  async function prepareGistAuth() {
    const tokenInput = document.getElementById('syncGithubToken');
    const gistIdInput = document.getElementById('syncGistId');
    if (tokenInput && tokenInput.value.trim()) {
      syncConfig.githubToken = tokenInput.value.trim();
    }
    if (gistIdInput && gistIdInput.value.trim()) {
      syncConfig.gistId = gistIdInput.value.trim();
    }

    const token = syncConfig.githubToken ? syncConfig.githubToken.trim() : '';
    if (!token) {
      const configBody = document.getElementById('syncConfigBody');
      const configChevron = document.getElementById('syncConfigChevron');
      if (configBody) configBody.style.display = 'flex';
      if (configChevron) configChevron.style.transform = 'rotate(180deg)';
      if (tokenInput) tokenInput.focus();
      showToast('請先展開「Gist 連線設定」輸入 GitHub Token (可點選連結一鍵產生)');
      return false;
    }

    if (token.startsWith('github_pat_')) {
      showToast('GitHub 細粒度 Token (github_pat_) 不支援 Gist，請使用 Classic Token (以 ghp_ 開頭)');
      return false;
    }

    saveSyncConfig();
    updateSyncModalStatus();
    return true;
  }

  // 自動搜尋使用者 GitHub 帳號中現有的 Task Desk Gist
  async function findUserExistingGist(token) {
    if (!token) return null;
    try {
      const resp = await fetch('https://api.github.com/gists?per_page=30', {
        headers: {
          'Authorization': `token ${token}`,
          'Accept': 'application/vnd.github.v3+json'
        }
      });
      if (!resp.ok) return null;
      const gists = await resp.json();
      if (!Array.isArray(gists)) return null;

      const candidates = gists.filter(g => {
        if (g.files && g.files['taskdesk-sync.json']) return true;
        if (g.description && g.description.includes('Task Desk')) return true;
        return false;
      });

      if (candidates.length === 0) return null;

      // 依據 taskdesk-sync.json 的檔案大小降序排序（優先選取真正存有任務的 Gist，避免選到 0 筆空檔）
      candidates.sort((a, b) => {
        const sizeA = a.files && a.files['taskdesk-sync.json'] ? (a.files['taskdesk-sync.json'].size || 0) : 0;
        const sizeB = b.files && b.files['taskdesk-sync.json'] ? (b.files['taskdesk-sync.json'].size || 0) : 0;
        return sizeB - sizeA;
      });

      return candidates[0].id;
    } catch (e) {
      console.warn('自動搜尋 Gist 失敗:', e);
      return null;
    }
  }

  // 智慧雙向合併函式（委託給純函式 SyncEngine）
  function smartMergeItems(localList, remoteList, options) {
    return SyncEngine.smartMergeItems(localList, remoteList, options);
  }

  // GitHub Gist API: 上傳本機 (Push)
  async function pushToGist() {
    if (!(await prepareGistAuth())) return;
    const token = syncConfig.githubToken.trim();
    const payload = createPortableDataPayload();

    const filesBody = {
      'taskdesk-sync.json': {
        content: JSON.stringify(payload, null, 2)
      }
    };

    try {
      showToast(`正在上傳本機 ${items.length} 筆任務至 GitHub Gist…`);

      // 若未指定 Gist ID，先搜尋是否已有現成 Gist，避免重複建立
      if (!syncConfig.gistId || !syncConfig.gistId.trim()) {
        const existingId = await findUserExistingGist(token);
        if (existingId) {
          syncConfig.gistId = existingId;
          saveSyncConfig();
          updateSyncModalStatus();
        }
      }

      let resp;
      if (!syncConfig.gistId || !syncConfig.gistId.trim()) {
        // 首次建立私人 Gist
        resp = await fetch('https://api.github.com/gists', {
          method: 'POST',
          headers: {
            'Authorization': `token ${token}`,
            'Content-Type': 'application/json',
            'Accept': 'application/vnd.github.v3+json'
          },
          body: JSON.stringify({
            description: 'Task Desk Personal Synchronization',
            public: false,
            files: filesBody
          })
        });

        if (!resp.ok) {
          if (resp.status === 401) throw new Error('GitHub 認證失敗 (401)：Token 無效或過期，請確認為 Classic Token');
          if (resp.status === 403) throw new Error('權限不足 (403)：請確認 Token 具備 gist 權限');
          throw new Error(`建立 Gist 失敗 (${resp.status})`);
        }
        const data = await resp.json();
        syncConfig.gistId = data.id;
      } else {
        // 更新現有 Gist
        resp = await fetch(`https://api.github.com/gists/${syncConfig.gistId.trim()}`, {
          method: 'PATCH',
          headers: {
            'Authorization': `token ${token}`,
            'Content-Type': 'application/json',
            'Accept': 'application/vnd.github.v3+json'
          },
          body: JSON.stringify({
            description: 'Task Desk Personal Synchronization',
            files: filesBody
          })
        });

        if (!resp.ok) {
          if (resp.status === 401) throw new Error('GitHub 認證失敗 (401)：Token 無效或過期');
          if (resp.status === 404) throw new Error(`找不到 Gist (404)：Gist ID (${syncConfig.gistId}) 不存在或無權存取`);
          throw new Error(`更新 Gist 失敗 (${resp.status})`);
        }
      }

      syncConfig.lastSyncTime = Date.now();
      saveSyncConfig();
      updateSyncModalStatus();
      checkRemoteGistStatus(false);
      showToast(`上傳同步成功！已將本機 ${items.length} 筆任務推送到 Gist`);
    } catch (err) {
      console.error(err);
      showToast(err.message || '上傳失敗，請確認網路與 Token');
    }
  }

  // GitHub Gist API: 從雲端拉取 (Pull)
  async function pullFromGist() {
    if (!(await prepareGistAuth())) return;
    const token = syncConfig.githubToken.trim();
    let gistId = syncConfig.gistId ? syncConfig.gistId.trim() : '';

    // 若未填 Gist ID，自動在帳號中尋找現有 Task Desk Gist
    if (!gistId) {
      showToast('正在搜尋您 GitHub 上的備份 Gist…');
      const foundId = await findUserExistingGist(token);
      if (foundId) {
        gistId = foundId;
        syncConfig.gistId = foundId;
        saveSyncConfig();
        updateSyncModalStatus();
        showToast(`已自動連線至現有 Gist (${foundId.substring(0, 8)}…)！正在下載…`);
      } else {
        showToast('找不到現有 Task Desk Gist。若為初次使用，請先點擊「智慧雙向合併」進行初次建立');
        return;
      }
    }

    try {
      showToast('正在從 GitHub Gist 下載…');
      const resp = await fetch(`https://api.github.com/gists/${gistId}`, {
        headers: {
          'Authorization': `token ${token}`,
          'Accept': 'application/vnd.github.v3+json'
        }
      });

      if (!resp.ok) {
        if (resp.status === 401) throw new Error('GitHub 認證失敗 (401)：Token 無效或已過期');
        if (resp.status === 404) throw new Error(`找不到 Gist (404)：Gist ID (${gistId}) 不存在`);
        throw new Error(`獲取 Gist 失敗 (${resp.status})`);
      }

      const data = await resp.json();
      const fileData = data.files && data.files['taskdesk-sync.json'];
      if (!fileData || !fileData.content) {
        throw new Error('此 Gist 中找不到 taskdesk-sync.json 檔案');
      }

      const remotePayload = JSON.parse(fileData.content);
      if (!remotePayload || !Array.isArray(remotePayload.items)) {
        throw new Error('Gist 中的資料格式不正確');
      }

      // 安全防護：若本地有任務但遠端為 0 筆，防止誤按 Pull 覆蓋清空
      if (items.length > 0 && remotePayload.items.length === 0) {
        const proceed = confirm(`警告：雲端 Gist 目前儲存了 0 筆任務，但您本機有 ${items.length} 筆任務！\n\n若強制「下載」將會覆蓋清空本機任務。\n建議改用「智慧雙向合併」即可將本機任務同步至雲端並保留。\n\n您確定仍要從雲端下載並清空本機嗎？`);
        if (!proceed) {
          showToast('已取消下載，保留本機現有任務');
          return;
        }
      }

      createSyncUndoSnapshot();
      items = SyncEngine.sanitizeItems(remotePayload.items);
      projects = SyncEngine.mergeProjects(projects, remotePayload.projects);
      if (remotePayload.tombstones) {
        tombstones = SyncEngine.sanitizeTombstones(remotePayload.tombstones);
      }
      if (Array.isArray(remotePayload.focusSessions)) {
        saveFocusSessions(remotePayload.focusSessions);
      }
      if (remotePayload.settings) {
        const cleanSettings = SyncEngine.getPortableSettings(remotePayload.settings);
        if (cleanSettings) {
          settings = Object.assign({}, settings, cleanSettings);
          saveSettings();
          applyTheme(settings.theme);
          applySafeTop(settings.safeTop);
        }
      }
      saveItems();
      saveProjects();
      syncConfig.lastSyncTime = Date.now();
      saveSyncConfig();
      renderAll();
      updateSyncModalStatus();
      checkRemoteGistStatus(false);

      if (items.length === 0) {
        showToast('雲端下載成功，但該 Gist 目前內容為 0 筆任務。\n若任務在另一台裝置，請先在該裝置點擊「上傳本機 (Push)」！');
      } else {
        showToast(`雲端下載成功！（共 ${items.length} 筆任務）`);
      }
    } catch (err) {
      console.error(err);
      showToast(err.message || '下載失敗，請確認網路與設定');
    }
  }

  // GitHub Gist API: 智慧雙向合併 (Merge)
  async function mergeWithGist() {
    if (!(await prepareGistAuth())) return;
    const token = syncConfig.githubToken.trim();
    let gistId = syncConfig.gistId ? syncConfig.gistId.trim() : '';

    // 若未填 Gist ID，先檢查是否帳號已有現存的 TaskDesk Gist（避免跨裝置各自建出不同 Gist）
    if (!gistId) {
      showToast('正在偵測您 GitHub 上的現有備份…');
      const foundId = await findUserExistingGist(token);
      if (foundId) {
        gistId = foundId;
        syncConfig.gistId = foundId;
        saveSyncConfig();
        updateSyncModalStatus();
        showToast(`已找到現有 Gist (${foundId.substring(0, 8)}…)！正在進行雙向合併…`);
      } else {
        // 帳號中確實無 Gist，進行初次建立上傳
        await pushToGist();
        return;
      }
    }

    try {
      showToast('正在與雲端進行雙向合併…');
      createSyncUndoSnapshot();
      const resp = await fetch(`https://api.github.com/gists/${gistId}`, {
        headers: {
          'Authorization': `token ${token}`,
          'Accept': 'application/vnd.github.v3+json'
        }
      });

      if (!resp.ok) {
        if (resp.status === 401) throw new Error('GitHub 認證失敗 (401)：Token 無效或過期');
        if (resp.status === 404) throw new Error(`找不到 Gist (404)：Gist ID (${gistId}) 不存在`);
        throw new Error(`讀取遠端 Gist 失敗 (${resp.status})`);
      }

      const data = await resp.json();
      const fileData = data.files && data.files['taskdesk-sync.json'];
      let remoteItems = [];
      let remotePayload = null;
      if (fileData && fileData.content) {
        remotePayload = JSON.parse(fileData.content);
        if (remotePayload && Array.isArray(remotePayload.items)) {
          remoteItems = remotePayload.items;
        }
      }

      // 進行無失真時間戳雙向合併 (使用純函式模組)
      const mergeRes = SyncEngine.smartMergeData({
        items: items,
        tombstones: tombstones
      }, {
        items: remoteItems,
        tombstones: remotePayload && remotePayload.tombstones
      });

      items = mergeRes.items;
      tombstones = mergeRes.tombstones;
      projects = SyncEngine.mergeProjects(projects, remotePayload && remotePayload.projects);
      saveProjects();

      if (remotePayload && remotePayload.settings) {
        const cleanSettings = SyncEngine.getPortableSettings(remotePayload.settings);
        if (cleanSettings) {
          const localSettingsTime = settings.updatedAt || 0;
          const remoteSettingsTime = cleanSettings.updatedAt || 0;
          if (remoteSettingsTime >= localSettingsTime) {
            settings = Object.assign({}, settings, cleanSettings);
          } else {
            settings = Object.assign({}, cleanSettings, settings);
          }
          saveSettings();
          applyTheme(settings.theme);
          applySafeTop(settings.safeTop);
        }
      }
      saveItems();

      // 將合併後的最新資料寫回 Gist (包含 tombstones)
      mergeRemoteFocusSessions(remotePayload && remotePayload.focusSessions);

      const payload = createPortableDataPayload();

      const patchResp = await fetch(`https://api.github.com/gists/${gistId}`, {
        method: 'PATCH',
        headers: {
          'Authorization': `token ${token}`,
          'Content-Type': 'application/json',
          'Accept': 'application/vnd.github.v3+json'
        },
        body: JSON.stringify({
          description: 'Task Desk Personal Synchronization',
          files: {
            'taskdesk-sync.json': {
              content: JSON.stringify(payload, null, 2)
            }
          }
        })
      });

      if (!patchResp.ok) {
        throw new Error(`回寫雲端失敗 (${patchResp.status})`);
      }

      syncConfig.lastSyncTime = Date.now();
      saveSyncConfig();
      renderAll();
      updateSyncModalStatus();
      checkRemoteGistStatus(false);

      if (items.length === 0) {
        showToast('雙向合併完成，但兩端目前皆無任務（共 0 筆）。\n若任務在另一台裝置，請先在該裝置點擊「上傳本機 (Push)」！');
      } else {
        showToast(`雙向合併完成！保留兩端最新狀態（共 ${items.length} 筆任務）`);
      }
    } catch (err) {
      console.error(err);
      showToast(err.message || '合併同步中斷，請檢查網路');
    }
  }

  // 裝置直傳：複製本機同步碼
  function copySyncCode() {
    const payload = createPortableDataPayload();
    const jsonStr = JSON.stringify(payload);
    // Base64 編碼
    const base64Code = btoa(encodeURIComponent(jsonStr));
    navigator.clipboard.writeText(base64Code).then(() => {
      showToast('已複製同步碼！可在手機 App 點「貼上同步碼」');
    }).catch(() => {
      prompt('請手動複製下列同步碼：', base64Code);
    });
  }

  // 裝置直傳：解析並合併同步碼
  function applySyncCode(base64Str) {
    if (!base64Str || !base64Str.trim()) {
      showToast('請先貼上同步碼');
      return;
    }
    try {
      const decodedJson = decodeURIComponent(atob(base64Str.trim()));
      const data = JSON.parse(decodedJson);
      if (!data || !Array.isArray(data.items)) {
        showToast('同步碼內容無效');
        return;
      }
      createSyncUndoSnapshot();
      const mergeRes = SyncEngine.smartMergeData({
        items: items,
        tombstones: tombstones
      }, {
        items: data.items,
        tombstones: data.tombstones
      });
      items = mergeRes.items;
      tombstones = mergeRes.tombstones;
      projects = SyncEngine.mergeProjects(projects, data.projects);
      saveProjects();
      mergeRemoteFocusSessions(data.focusSessions);
      if (data.settings) {
        const cleanSettings = SyncEngine.getPortableSettings(data.settings);
        if (cleanSettings) {
          settings = Object.assign({}, settings, cleanSettings);
          saveSettings();
          applyTheme(settings.theme);
          applySafeTop(settings.safeTop);
        }
      }
      saveItems();
      renderAll();
      showToast(`同步碼合併成功！（目前共 ${items.length} 筆任務）`);
      document.getElementById('syncCodePasteArea').style.display = 'none';
      document.getElementById('syncCodeInput').value = '';
    } catch (e) {
      console.error(e);
      showToast('解析同步碼失敗，請確認格式');
    }
  }

  // --- 事件監聽配置 ---
  function setupEventListeners() {
    safeOn('btnOpenProjects', 'click', openProjectsModal);
    safeOn('btnCloseProjects', 'click', () => {
      const modal = document.getElementById('modalProjects');
      if (modal) modal.style.display = 'none';
    });
    safeOn('btnCloseProjectEditor', 'click', closeProjectForm);
    safeOn('btnNewProject', 'click', () => openProjectForm());
    safeOn('btnCancelProjectForm', 'click', () => setProjectEditSection(null));
    const projectForm = document.getElementById('projectForm');
    if (projectForm) {
      projectForm.addEventListener('submit', (event) => {
        event.preventDefault();
        const name = document.getElementById('projectName').value.trim();
        if (!name) return;
        const now = Date.now();
        const editingId = document.getElementById('projectEditingId').value;
        const existing = editingId ? getProjectById(editingId) : null;
        const milestoneLines = document.getElementById('projectMilestones').value
          .split(/\r?\n/)
          .map(line => line.trim())
          .filter(Boolean);
        const milestones = milestoneLines.map((line, index) => {
          const [titlePart, deadlinePart] = line.split('|').map(part => part.trim());
          return {
            id: existing && existing.milestones[index] ? existing.milestones[index].id : `m_${now.toString(36)}_${index}`,
            title: titlePart,
            deadline: deadlinePart && SyncEngine.isValidDateString(deadlinePart) ? deadlinePart : null,
            done: existing && existing.milestones[index] ? existing.milestones[index].done : false,
            inboxItemId: existing && existing.milestones[index] ? existing.milestones[index].inboxItemId : null,
            order: index
          };
        });
        const project = existing || {
          id: `p_${now.toString(36)}_${Math.random().toString(36).slice(2, 7)}`,
          createdAt: now,
          archived: false,
          milestones: []
        };
        project.name = name;
        project.description = document.getElementById('projectDescription').value.trim();
        project.startDate = document.getElementById('projectStartDate').value || null;
        project.deadline = document.getElementById('projectDeadline').value || null;
        project.milestones = milestones;
        project.updatedAt = now;
        if (!existing) projects.unshift(project);
        projects = SyncEngine.sanitizeProjects(projects);
        saveProjects();
        renderProjects();
        document.getElementById('projectEditorTitle').textContent = project.name;
        renderProjectDetails(project);
        setProjectEditSection(null);
        showToast(existing ? '專案已更新' : '專案已建立');
      });
    }
    document.querySelectorAll('.project-range-btn').forEach(button => {
      button.addEventListener('click', () => {
        const range = button.dataset.range;
        const startInput = document.getElementById('projectStatsStart');
        const endInput = document.getElementById('projectStatsEnd');
        const now = new Date();
        if (range === 'all') {
          startInput.value = '';
          endInput.value = '';
        } else {
          const start = new Date(now);
          if (range === 'week') {
            const day = start.getDay();
            start.setDate(start.getDate() - (day === 0 ? 6 : day - 1));
          } else {
            start.setDate(1);
          }
          const toDateValue = date => `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
          startInput.value = toDateValue(start);
          endInput.value = toDateValue(now);
        }
        renderProjects();
      });
    });
    ['projectStatsStart', 'projectStatsEnd'].forEach(id => {
      const input = document.getElementById(id);
      if (input) input.addEventListener('change', renderProjects);
    });
    // 收集箱尺寸選擇器 (預設為 auto 自動推估，抓不準則自動歸為 5-10m 試水溫)
    let selectedCaptureSize = 'auto';
    let selectedCaptureDeadline = null;

    const sizeSelector = document.getElementById('captureSizeSelector');
    if (sizeSelector) {
      sizeSelector.querySelectorAll('.size-btn').forEach(btn => {
        btn.addEventListener('click', () => {
          sizeSelector.querySelectorAll('.size-btn').forEach(b => b.classList.remove('active'));
          btn.classList.add('active');
          selectedCaptureSize = btn.dataset.size || 'auto';
        });
      });
    }

    // 截止死線切換 (僅背景加權，主介面卡片不直接顯示)
    const btnToggleDeadline = document.getElementById('btnToggleCaptureDeadline');
    const inputDeadline = document.getElementById('inputCaptureDeadline');
    const deadlineBadgeText = document.getElementById('captureDeadlineBadgeText');

    if (btnToggleDeadline && inputDeadline) {
      btnToggleDeadline.addEventListener('click', () => {
        const isHidden = inputDeadline.style.display === 'none';
        inputDeadline.style.display = isHidden ? 'inline-block' : 'none';
        if (isHidden) inputDeadline.focus();
      });

      inputDeadline.addEventListener('change', (e) => {
        selectedCaptureDeadline = e.target.value || null;
        if (selectedCaptureDeadline) {
          btnToggleDeadline.classList.add('has-deadline');
          if (deadlineBadgeText) deadlineBadgeText.textContent = selectedCaptureDeadline.substring(5);
        } else {
          btnToggleDeadline.classList.remove('has-deadline');
          if (deadlineBadgeText) deadlineBadgeText.textContent = '死線';
        }
      });
    }

    // 每日習慣標記切換
    const btnToggleRoutine = document.getElementById('btnToggleCaptureRoutine');
    const routineBadgeText = document.getElementById('captureRoutineBadgeText');
    if (btnToggleRoutine) {
      btnToggleRoutine.addEventListener('click', () => {
        isCaptureRoutineActive = !isCaptureRoutineActive;
        if (isCaptureRoutineActive) {
          btnToggleRoutine.classList.add('has-deadline');
          btnToggleRoutine.style.background = 'rgba(99, 102, 241, 0.2)';
          btnToggleRoutine.style.borderColor = 'rgba(99, 102, 241, 0.5)';
          if (routineBadgeText) routineBadgeText.textContent = '每日習慣';
        } else {
          btnToggleRoutine.classList.remove('has-deadline');
          btnToggleRoutine.style.background = '';
          btnToggleRoutine.style.borderColor = '';
          if (routineBadgeText) routineBadgeText.textContent = '習慣';
        }
      });
    }

    // 收集箱批次送出
    const btnCapture = document.getElementById('btnCaptureSubmit');
    const inputCapture = document.getElementById('inputCapture');

    const handleCapture = () => {
      const raw = inputCapture.value;
      if (!raw || !raw.trim()) return;
      const parsed = parseBatchInput(raw);
      if (parsed.length > 0) {
        const added = addItemsToInbox(parsed, selectedCaptureSize, null, selectedCaptureDeadline);
        inputCapture.value = '';
        if (inputDeadline) {
          inputDeadline.value = '';
          inputDeadline.style.display = 'none';
        }
        selectedCaptureDeadline = null;
        if (btnToggleDeadline) btnToggleDeadline.classList.remove('has-deadline');
        if (deadlineBadgeText) deadlineBadgeText.textContent = '死線';

        if (isCaptureRoutineActive) {
          isCaptureRoutineActive = false;
          if (btnToggleRoutine) {
            btnToggleRoutine.classList.remove('has-deadline');
            btnToggleRoutine.style.background = '';
            btnToggleRoutine.style.borderColor = '';
          }
          if (routineBadgeText) routineBadgeText.textContent = '習慣';
        }
        const routineCount = added.filter(item => item.isRoutine).length;
        const taskCount = added.length - routineCount;
        const destinations = [];
        if (routineCount) destinations.push(`習慣庫 ${routineCount} 項`);
        if (taskCount) destinations.push(`收集箱 ${taskCount} 件`);
        if (destinations.length) showToast(`已存入${destinations.join('、')}`);
      }
    };

    btnCapture.addEventListener('click', handleCapture);
    inputCapture.addEventListener('keydown', (e) => {
      if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
        handleCapture();
      }
    });

    // 工作桌頁籤切換 (今日 / 本週)
    const tabToday = document.getElementById('tabWorkbenchToday');
    const tabWeek = document.getElementById('tabWorkbenchWeek');
    if (tabToday) {
      tabToday.addEventListener('click', () => switchWorkbench('today'));
    }
    if (tabWeek) {
      tabWeek.addEventListener('click', () => switchWorkbench('week'));
    }

    // 工作桌抽屜底座 (Desk Drawers Dock)
    const dockBtns = [
      { id: 'dockBtnInbox', drawer: 'inbox' },
      { id: 'dockBtnKeep', drawer: 'keep' },
      { id: 'dockBtnRelease', drawer: 'release' },
      { id: 'dockBtnHistory', drawer: 'history' }
    ];
    dockBtns.forEach(d => {
      const btn = document.getElementById(d.id);
      if (btn) {
        btn.addEventListener('click', () => openDrawer(d.drawer));
      }
    });

    const dockIndicator = document.getElementById('dockIndicator');
    if (dockIndicator) {
      dockIndicator.addEventListener('click', (e) => {
        e.stopPropagation();
        openDrawer('inbox');
      });
    }

    const deskDrawersDock = document.getElementById('deskDrawersDock');
    if (deskDrawersDock) {
      deskDrawersDock.addEventListener('click', (e) => {
        if (!e.target.closest('.dock-drawer-btn')) {
          openDrawer('inbox');
        }
      });
    }

    // 抽屜內標籤頁切換
    ['inbox', 'keep', 'release', 'history'].forEach(drawerKey => {
      const tabId = `drawerTab${drawerKey.charAt(0).toUpperCase() + drawerKey.slice(1)}`;
      const tabEl = document.getElementById(tabId);
      if (tabEl) {
        tabEl.addEventListener('click', () => switchDrawerTab(drawerKey));
      }
    });

    // 抽屜關閉 / 推回操作
    const btnCloseDrawer = document.getElementById('btnCloseDrawer');
    if (btnCloseDrawer) btnCloseDrawer.addEventListener('click', closeDrawer);
    const drawerPullBar = document.getElementById('drawerPullBar');
    if (drawerPullBar) drawerPullBar.addEventListener('click', closeDrawer);
    const drawerBackdrop = document.getElementById('drawerBackdrop');
    if (drawerBackdrop) drawerBackdrop.addEventListener('click', closeDrawer);

    // 抽屜內歷史檔案匯出按鈕
    const btnDrawerExpMd = document.getElementById('btnDrawerExportMd');
    if (btnDrawerExpMd) btnDrawerExpMd.addEventListener('click', exportHistoryMarkdown);
    const btnDrawerExpJson = document.getElementById('btnDrawerExportJson');
    if (btnDrawerExpJson) btnDrawerExpJson.addEventListener('click', exportHistoryJson);

    // --- 桌上工具選單 (Nav Tools Popover) ---
    function openNavTools() {
      const menu = document.getElementById('navToolsMenu');
      const backdrop = document.getElementById('navToolsBackdrop');
      const toggle = document.getElementById('btnNavToolsToggle');
      if (!menu || !backdrop) return;
      backdrop.style.display = 'block';
      menu.style.display = 'flex';
      if (toggle) toggle.setAttribute('aria-expanded', 'true');
    }

    function closeNavTools() {
      const menu = document.getElementById('navToolsMenu');
      const backdrop = document.getElementById('navToolsBackdrop');
      const toggle = document.getElementById('btnNavToolsToggle');
      if (!menu || !backdrop) return;
      backdrop.style.display = 'none';
      menu.style.display = 'none';
      if (toggle) toggle.setAttribute('aria-expanded', 'false');
    }

    const btnNavToolsToggle = document.getElementById('btnNavToolsToggle');
    if (btnNavToolsToggle) {
      btnNavToolsToggle.addEventListener('click', (e) => {
        e.stopPropagation();
        const menu = document.getElementById('navToolsMenu');
        if (menu && menu.style.display !== 'none') {
          closeNavTools();
        } else {
          openNavTools();
        }
      });
    }

    const btnCloseNavTools = document.getElementById('btnCloseNavTools');
    if (btnCloseNavTools) {
      ['click', 'touchend'].forEach(evt => {
        btnCloseNavTools.addEventListener(evt, (e) => {
          e.stopPropagation();
          e.preventDefault();
          closeNavTools();
        });
      });
    }

    const btnDismissNavTools = document.getElementById('btnDismissNavTools');
    if (btnDismissNavTools) {
      ['click', 'touchend'].forEach(evt => {
        btnDismissNavTools.addEventListener(evt, (e) => {
          e.stopPropagation();
          e.preventDefault();
          closeNavTools();
        });
      });
    }

    const navToolsBackdrop = document.getElementById('navToolsBackdrop');
    if (navToolsBackdrop) {
      ['click', 'touchend', 'pointerdown'].forEach(evt => {
        navToolsBackdrop.addEventListener(evt, (e) => {
          e.stopPropagation();
          e.preventDefault();
          closeNavTools();
        });
      });
    }

    // 點擊選單外部區域隨時關閉防呆
    document.addEventListener('pointerdown', (e) => {
      const menu = document.getElementById('navToolsMenu');
      const toggle = document.getElementById('btnNavToolsToggle');
      if (!menu || menu.style.display === 'none') return;
      if (!menu.contains(e.target) && !toggle.contains(e.target)) {
        closeNavTools();
      }
    });

    // 鍵盤 ESC 鍵關閉
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') {
        const menu = document.getElementById('navToolsMenu');
        if (menu && menu.style.display !== 'none') {
          closeNavTools();
        }
      }
    });

    // 工具選單項目事件
    const mItemAnalytics = document.getElementById('menuItemAnalytics');
    if (mItemAnalytics) {
      mItemAnalytics.addEventListener('click', () => {
        closeNavTools();
        openAnalyticsModal();
      });
    }

    safeOn('btnCloseAnalytics', 'click', closeAnalyticsModal);
    safeOn('btnCloseAnalyticsFooter', 'click', closeAnalyticsModal);

    const timeFilter = document.getElementById('analyticsTimeFilter');
    if (timeFilter) {
      timeFilter.querySelectorAll('.analytics-filter-btn').forEach(btn => {
        btn.addEventListener('click', () => {
          setAnalyticsTimeRange(btn.dataset.range);
        });
      });
    }

    document.querySelectorAll('.analytics-tab-btn').forEach(btn => {
      btn.addEventListener('click', () => {
        switchAnalyticsTab(btn.dataset.tab);
      });
    });
    document.querySelectorAll('.history-view-btn').forEach(btn => {
      btn.addEventListener('click', () => {
        analyticsState.historyView = btn.dataset.historyView;
        renderCompletedTaskHistory();
      });
    });
    safeOn('historyDateFilter', 'input', (event) => {
      analyticsState.historyDate = event.target.value;
      renderCompletedTaskHistory();
    });
    safeOn('historyKeywordFilter', 'input', (event) => {
      analyticsState.historyQuery = event.target.value;
      renderCompletedTaskHistory();
    });
    safeOn('historyTypeFilter', 'change', (event) => {
      analyticsState.historyType = event.target.value;
      renderCompletedTaskHistory();
    });
    safeOn('btnHistoryFilterClear', 'click', () => {
      analyticsState.historyDate = '';
      analyticsState.historyQuery = '';
      analyticsState.historyType = '';
      renderCompletedTaskHistory();
    });

    safeOn('btnExportSessionsCsv', 'click', exportFocusSessionsCsv);
    safeOn('btnExportSessionsJson', 'click', exportFocusSessionsJson);
    safeOn('btnClearSessions', 'click', clearAllFocusSessions);

    const mItemMatrix = document.getElementById('menuItemMatrix');
    if (mItemMatrix) {
      mItemMatrix.addEventListener('click', () => {
        closeNavTools();
        openMatrixModal();
      });
    }

    const mItemStatus = document.getElementById('menuItemStatusConsult');
    if (mItemStatus) {
      mItemStatus.addEventListener('click', () => {
        closeNavTools();
        openConsultModal();
      });
    }

    const mItemSync = document.getElementById('menuItemSync');
    if (mItemSync) {
      mItemSync.addEventListener('click', () => {
        closeNavTools();
        updateSyncModalStatus();
        document.getElementById('modalSync').style.display = 'flex';
        checkRemoteGistStatus(false);
      });
    }

    const mItemImport = document.getElementById('menuItemImport');
    if (mItemImport) {
      mItemImport.addEventListener('click', () => {
        closeNavTools();
        document.getElementById('modalImport').style.display = 'flex';
        if (activeImportTab === 'text' && importTextArea) {
          setTimeout(() => importTextArea.focus(), 80);
        }
      });
    }

    const mItemHistory = document.getElementById('menuItemHistory');
    if (mItemHistory) {
      mItemHistory.addEventListener('click', () => {
        closeNavTools();
        openDrawer('history');
      });
    }

    const mItemSettings = document.getElementById('menuItemSettings');
    if (mItemSettings) {
      mItemSettings.addEventListener('click', () => {
        closeNavTools();
        openSettingsModal();
      });
    }

    const mItemRoutines = document.getElementById('menuItemRoutines');
    if (mItemRoutines) {
      mItemRoutines.addEventListener('click', () => {
        closeNavTools();
        openRoutinesModal();
      });
    }

    const btnOpenSyncFromSettings = document.getElementById('btnOpenSyncFromSettings');
    if (btnOpenSyncFromSettings) {
      btnOpenSyncFromSettings.addEventListener('click', () => {
        const modalSettings = document.getElementById('modalSettings');
        if (modalSettings) modalSettings.style.display = 'none';
        updateSyncModalStatus();
        const modalSync = document.getElementById('modalSync');
        if (modalSync) modalSync.style.display = 'flex';
        checkRemoteGistStatus(false);
      });
    }

    const btnOpenRoutinesFromSettings = document.getElementById('btnOpenRoutinesFromSettings');
    if (btnOpenRoutinesFromSettings) {
      btnOpenRoutinesFromSettings.addEventListener('click', () => {
        const modalSettings = document.getElementById('modalSettings');
        if (modalSettings) modalSettings.style.display = 'none';
        openRoutinesModal();
      });
    }

    // 常駐環境推薦條 (Ambient Suggestion Bar)
    const btnAmbientAccept = document.getElementById('btnAmbientAccept');
    if (btnAmbientAccept) btnAmbientAccept.addEventListener('click', handleAmbientAccept);

    const btnAmbientNext = document.getElementById('btnAmbientNext');
    if (btnAmbientNext) btnAmbientNext.addEventListener('click', handleAmbientNext);

    const btnAmbientDismiss = document.getElementById('btnAmbientDismiss');
    if (btnAmbientDismiss) btnAmbientDismiss.addEventListener('click', handleAmbientDismiss);

    const btnAmbientWhy = document.getElementById('btnAmbientWhy');
    if (btnAmbientWhy) btnAmbientWhy.addEventListener('click', toggleAmbientReasonDetail);

    // 懸浮生活與常規泡泡 (Habit Bubble)
    const btnHabitBubbleStart = document.getElementById('btnHabitBubbleStart');
    if (btnHabitBubbleStart) {
      btnHabitBubbleStart.addEventListener('click', () => {
        if (activeHabitBubbleItem) {
          if (activeHabitBubbleItem.isNow) toggleItemDone(activeHabitBubbleItem.id, true);
          else setAsNow(activeHabitBubbleItem.id);
        }
      });
    }

    const btnHabitBubbleDismiss = document.getElementById('btnHabitBubbleDismiss');
    if (btnHabitBubbleDismiss) {
      btnHabitBubbleDismiss.addEventListener('click', () => {
        if (activeHabitBubbleItem?.isNow) {
          toggleItemNow(activeHabitBubbleItem.id);
          return;
        }
        currentUserState.dismissedHabitBubbleDate = getTodayDateStr();
        saveUserState();
        const container = document.getElementById('habitBubbleContainer');
        if (container) container.style.display = 'none';
        showToast('今日已收起習慣建議');
      });
    }

    // 熱力圖分軌切換 (Heatmap Track Switcher)
    const heatmapTrackBtns = document.querySelectorAll('.heatmap-track-btn');
    heatmapTrackBtns.forEach(btn => {
      btn.addEventListener('click', () => {
        const track = btn.dataset.track;
        if (track) {
          renderActivityHeatmap(track);
        }
      });
    });

    const ambientStatePill = document.getElementById('ambientStatePill');
    if (ambientStatePill) {
      ambientStatePill.addEventListener('click', () => {
        showPostTaskCheckin(null, false);
      });
    }

    // 任務後 / 開工身心二維狀態速評 (Post-Task Check-in)
    const btnClosePostTaskCheckin = document.getElementById('btnClosePostTaskCheckin');
    if (btnClosePostTaskCheckin) {
      btnClosePostTaskCheckin.addEventListener('click', closePostTaskCheckin);
    }

    const stateCards = document.querySelectorAll('.state-choice-card');
    stateCards.forEach(btn => {
      btn.addEventListener('click', () => {
        const energy = btn.dataset.energy;
        const flow = btn.dataset.flow;
        if (energy && flow) {
          setUserState(energy, flow);
        }
      });
    });

    // 每日習慣管理 (Routines Modal)
    const btnCloseRoutines = document.getElementById('btnCloseRoutines');
    if (btnCloseRoutines) btnCloseRoutines.addEventListener('click', closeRoutinesModal);

    const btnDismissRoutines = document.getElementById('btnDismissRoutines');
    if (btnDismissRoutines) btnDismissRoutines.addEventListener('click', closeRoutinesModal);

    const btnAddRoutine = document.getElementById('btnAddRoutine');
    const inputNewRoutineText = document.getElementById('inputNewRoutineText');
    const selectRoutineTrigger = document.getElementById('selectRoutineTrigger');
    const selectRoutineCadence = document.getElementById('selectRoutineCadence');
    const inputNewRoutineEndDate = document.getElementById('inputNewRoutineEndDate');

    if (btnAddRoutine && inputNewRoutineText) {
      const handleAddRoutine = () => {
        const text = inputNewRoutineText.value;
        const trigger = selectRoutineTrigger ? selectRoutineTrigger.value : 'recharge';
        const cadenceVal = selectRoutineCadence ? selectRoutineCadence.value : 'daily';
        let cadence = 'daily';
        let weeklyTarget = 2;
        if (cadenceVal.startsWith('weekly_')) {
          cadence = 'weekly';
          weeklyTarget = parseInt(cadenceVal.split('_')[1], 10) || 2;
        }
        if (text && text.trim()) {
          if (inputNewRoutineEndDate.validity.badInput
            || (inputNewRoutineEndDate.value && !SyncEngine.isValidDateString(inputNewRoutineEndDate.value))) {
            showToast('請輸入有效的停止日期');
            return;
          }
          addRoutine(text, trigger, cadence, weeklyTarget, inputNewRoutineEndDate.value);
          inputNewRoutineText.value = '';
          inputNewRoutineEndDate.value = '';
        }
      };
      btnAddRoutine.addEventListener('click', handleAddRoutine);
      inputNewRoutineText.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') handleAddRoutine();
      });
    }

    // 任務屬性詳細設定 (Item Properties Modal)
    const btnCloseItemProperties = document.getElementById('btnCloseItemProperties');
    if (btnCloseItemProperties) btnCloseItemProperties.addEventListener('click', closeItemPropertiesModal);

    const btnCancelItemProperties = document.getElementById('btnCancelItemProperties');
    if (btnCancelItemProperties) btnCancelItemProperties.addEventListener('click', closeItemPropertiesModal);

    const btnSaveItemProperties = document.getElementById('btnSaveItemProperties');
    if (btnSaveItemProperties) btnSaveItemProperties.addEventListener('click', saveItemProperties);

    const btnPropClearDeadline = document.getElementById('btnPropClearDeadline');
    if (btnPropClearDeadline) {
      btnPropClearDeadline.addEventListener('click', () => {
        const inputDeadline = document.getElementById('propTaskDeadline');
        if (inputDeadline) inputDeadline.value = '';
      });
    }

    const propTaskIsRoutine = document.getElementById('propTaskIsRoutine');
    if (propTaskIsRoutine) {
      propTaskIsRoutine.addEventListener('change', updateItemPropertyRoutineFields);
    }

    const mItemLock = document.getElementById('menuItemLock');
    if (mItemLock) {
      mItemLock.addEventListener('click', () => {
        closeNavTools();
        lockApp();
      });
    }

    const mItemDownloadApk = document.getElementById('menuItemDownloadApk');
    if (mItemDownloadApk) {
      mItemDownloadApk.addEventListener('click', () => {
        closeNavTools();
      });
    }

    // Header 按鈕：幫我選 (客觀直接自動決定並指派「現在做這個」)
    const btnOpenConsult = document.getElementById('btnOpenConsult');
    if (btnOpenConsult) {
      btnOpenConsult.addEventListener('click', runAutoDecideTask);
    }

    // Header 按鈕：狀態諮詢 (手動依 5 個問題評估條件推薦)
    const btnOpenStatusConsult = document.getElementById('btnOpenStatusConsult');
    if (btnOpenStatusConsult) {
      btnOpenStatusConsult.addEventListener('click', openConsultModal);
    }

    // Auto-Decide 結果視窗事件
    const btnCloseAutoDecide = document.getElementById('btnCloseAutoDecide');
    if (btnCloseAutoDecide) {
      btnCloseAutoDecide.addEventListener('click', () => {
        document.getElementById('modalAutoDecide').style.display = 'none';
        autoDecidePreviewItemId = null;
      });
    }

    const btnAutoDecideAccept = document.getElementById('btnAutoDecideAccept');
    if (btnAutoDecideAccept) {
      btnAutoDecideAccept.addEventListener('click', () => {
        document.getElementById('modalAutoDecide').style.display = 'none';
        if (autoDecidePreviewItemId) {
          setAsNow(autoDecidePreviewItemId);
          autoDecidePreviewItemId = null;
          showToast('已採用推薦，聚焦現在任務！');
        }
      });
    }

    const btnAutoDecideNext = document.getElementById('btnAutoDecideNext');
    if (btnAutoDecideNext) {
      btnAutoDecideNext.addEventListener('click', () => {
        applyAutoDecideCandidate(autoDecideCurrentIndex + 1);
      });
    }

    const btnAutoDecideManual = document.getElementById('btnAutoDecideManual');
    if (btnAutoDecideManual) {
      btnAutoDecideManual.addEventListener('click', () => {
        document.getElementById('modalAutoDecide').style.display = 'none';
        openConsultModal();
      });
    }

    // Header 按鈕：四象限矩陣總覽
    const btnOpenMatrix = document.getElementById('btnOpenMatrix');
    if (btnOpenMatrix) {
      btnOpenMatrix.addEventListener('click', openMatrixModal);
    }
    const btnCloseMatrix = document.getElementById('btnCloseMatrix');
    if (btnCloseMatrix) {
      btnCloseMatrix.addEventListener('click', () => {
        document.getElementById('modalMatrix').style.display = 'none';
      });
    }
    const btnCloseMatrixFooter = document.getElementById('btnCloseMatrixFooter');
    if (btnCloseMatrixFooter) {
      btnCloseMatrixFooter.addEventListener('click', () => {
        document.getElementById('modalMatrix').style.display = 'none';
      });
    }

    // 矩陣範圍篩選頁籤
    const matrixFilterChips = document.getElementById('matrixFilterChips');
    if (matrixFilterChips) {
      matrixFilterChips.querySelectorAll('.matrix-filter-btn').forEach(btn => {
        btn.addEventListener('click', () => {
          matrixFilterChips.querySelectorAll('.matrix-filter-btn').forEach(b => b.classList.remove('active'));
          btn.classList.add('active');
          activeMatrixScope = btn.dataset.scope || 'active';
          renderMatrixModal();
        });
      });
    }

    // 狀態諮詢手動視窗關閉按鈕
    document.getElementById('btnCloseConsult').addEventListener('click', () => {
      document.getElementById('modalConsult').style.display = 'none';
    });

    // 狀態諮詢 Chip 選擇器事件
    document.querySelectorAll('.consult-chips').forEach(chipGroup => {
      const groupName = chipGroup.dataset.group;
      chipGroup.addEventListener('click', (e) => {
        const btn = e.target.closest('.consult-chip');
        if (!btn) return;

        chipGroup.querySelectorAll('.consult-chip').forEach(c => c.classList.remove('selected'));
        btn.classList.add('selected');

        const val = btn.dataset.value;
        if (groupName === 'place') consultState.selectedPlace = val;
        if (groupName === 'body') consultState.selectedBody = val;
        if (groupName === 'mind') consultState.selectedMind = val;
        if (groupName === 'time') consultState.selectedTime = val;
        if (groupName === 'later') consultState.selectedLater = val;
      });
    });

    document.getElementById('btnRunConsult').addEventListener('click', executeConsultation);

    // Header 按鈕：完成紀錄 (開啟歷史檔案抽屜)
    const btnOpenHist = document.getElementById('btnOpenHistory');
    if (btnOpenHist) {
      btnOpenHist.addEventListener('click', () => {
        openDrawer('history');
      });
    }
    document.getElementById('btnCloseHistory').addEventListener('click', () => {
      document.getElementById('modalHistory').style.display = 'none';
    });
    document.getElementById('btnCloseHistoryFooter').addEventListener('click', () => {
      document.getElementById('modalHistory').style.display = 'none';
    });

    // Header 按鈕：任務匯入
    const tabImportFile = document.getElementById('tabImportFile');
    const tabImportText = document.getElementById('tabImportText');
    const viewImportFile = document.getElementById('viewImportFile');
    const viewImportText = document.getElementById('viewImportText');
    const importDropzone = document.getElementById('importDropzone');
    const inputGoogleTaskFile = document.getElementById('inputGoogleTaskFile');
    const googleTasksParsedContainer = document.getElementById('googleTasksParsedContainer');
    const googleTaskListsContainer = document.getElementById('googleTaskListsContainer');
    const importFileName = document.getElementById('importFileName');
    const importFileOnlyUncompleted = document.getElementById('importFileOnlyUncompleted');
    const importFileTotalSelectedCount = document.getElementById('importFileTotalSelectedCount');
    const btnSelectAllLists = document.getElementById('btnSelectAllLists');
    const btnDeselectAllLists = document.getElementById('btnDeselectAllLists');
    const importTextArea = document.getElementById('importTextArea');
    const importNotice = document.getElementById('importParsedCountNotice');

    let currentParsedGoogleLists = null;
    let activeImportTab = 'file';

    // 頁籤切換
    function switchImportTab(tab) {
      activeImportTab = tab;
      if (tab === 'file') {
        tabImportFile.classList.add('active');
        tabImportText.classList.remove('active');
        viewImportFile.style.display = 'flex';
        viewImportText.style.display = 'none';
      } else {
        tabImportText.classList.add('active');
        tabImportFile.classList.remove('active');
        viewImportText.style.display = 'flex';
        viewImportFile.style.display = 'none';
        if (importTextArea) setTimeout(() => importTextArea.focus(), 80);
      }
    }

    if (tabImportFile) tabImportFile.addEventListener('click', () => switchImportTab('file'));
    if (tabImportText) tabImportText.addEventListener('click', () => switchImportTab('text'));

    // Google Tasks JSON / .Tasks 結構解析器
    function parseGoogleTasksStructure(rawContent) {
      let data;
      try {
        data = JSON.parse(rawContent);
      } catch (e) {
        return null;
      }
      if (!data || typeof data !== 'object') return null;

      let rawLists = [];
      if (Array.isArray(data)) {
        rawLists = [{ id: 'list_root', title: '匯入清單', items: data }];
      } else if (data.kind === 'tasks#taskLists' || Array.isArray(data.items)) {
        if (Array.isArray(data.items) && data.items.length > 0 && !data.items[0].items && (data.items[0].title || data.items[0].status)) {
          rawLists = [{ id: data.id || 'list_root', title: data.title || '主要清單', items: data.items }];
        } else {
          rawLists = Array.isArray(data.items) ? data.items : [];
        }
      } else {
        return null;
      }

      const lists = [];
      rawLists.forEach((lst, idx) => {
        if (!lst || typeof lst !== 'object') return;
        const listTitle = lst.title || `清單 ${idx + 1}`;
        const rawItems = Array.isArray(lst.items) ? lst.items : [];
        const uncompletedTasks = [];
        const completedTasks = [];

        function pushTaskItem(item, itemIdx, overrideParentId = null) {
          if (!item || typeof item !== 'object') return;
          const title = (item.title || item.text || item.summary || '').trim();
          if (!title) return;
          const isDone = (item.status === 'completed' || item.done === true);
          let deadline = null;
          if (item.due && typeof item.due === 'string') {
            const datePart = item.due.substring(0, 10);
            if (/^\d{4}-\d{2}-\d{2}$/.test(datePart)) {
              deadline = datePart;
            }
          }
          const noteText = (item.notes && typeof item.notes === 'string') ? item.notes.trim() : '';
          if (!deadline && noteText) {
            const m = noteText.match(/#deadline:(\d{4}-\d{2}-\d{2})/i) || noteText.match(/#(\d{4}-\d{2}-\d{2})/);
            if (m) deadline = m[1];
          }

          let doneAt = null;
          if (isDone) {
            if (item.completed) doneAt = new Date(item.completed).getTime();
            else if (item.doneAt) doneAt = Number(item.doneAt);
            else doneAt = Date.now();
          }

          const parentRawId = overrideParentId || item.parent || item.parentId || null;

          const taskObj = {
            id: item.id ? `gt_${item.id}` : `gt_${idx}_${itemIdx}`,
            rawId: item.id || null,
            parentRawId: parentRawId,
            text: title,
            notes: noteText,
            done: isDone,
            doneAt: doneAt,
            deadline: deadline,
            listTitle: listTitle,
            updatedAt: item.updated ? new Date(item.updated).getTime() : Date.now(),
            starred: !!item.starred
          };

          if (isDone) {
            completedTasks.push(taskObj);
          } else {
            uncompletedTasks.push(taskObj);
          }

          // 支援巢狀子任務結構 (若檔案包含 items / subtasks 陣列)
          if (Array.isArray(item.items) || Array.isArray(item.subtasks)) {
            const nested = item.items || item.subtasks;
            nested.forEach((subIt, subIdx) => {
              pushTaskItem(subIt, `${itemIdx}_sub_${subIdx}`, item.id || taskObj.id);
            });
          }
        }

        rawItems.forEach((item, itemIdx) => {
          pushTaskItem(item, itemIdx);
        });

        lists.push({
          id: lst.id || `list_${idx}`,
          title: listTitle,
          totalCount: uncompletedTasks.length + completedTasks.length,
          uncompletedCount: uncompletedTasks.length,
          completedCount: completedTasks.length,
          uncompletedTasks: uncompletedTasks,
          completedTasks: completedTasks,
          allTasks: uncompletedTasks.concat(completedTasks),
          selected: uncompletedTasks.length > 0 && uncompletedTasks.length <= 500
        });
      });
      return lists;
    }

    function renderGoogleTasksPreview() {
      if (!currentParsedGoogleLists || !googleTaskListsContainer) return;
      googleTaskListsContainer.innerHTML = '';

      const onlyUncompleted = importFileOnlyUncompleted ? importFileOnlyUncompleted.checked : true;
      let totalSelectedTasks = 0;

      currentParsedGoogleLists.forEach((lst, idx) => {
        const count = onlyUncompleted ? lst.uncompletedCount : lst.totalCount;
        if (lst.selected) {
          totalSelectedTasks += count;
        }

        const card = document.createElement('div');
        card.className = 'google-list-card';

        const headerRow = document.createElement('div');
        headerRow.className = 'google-list-header';

        const titleWrap = document.createElement('label');
        titleWrap.className = 'google-list-title-wrap';
        titleWrap.style.cursor = 'pointer';

        const check = document.createElement('input');
        check.type = 'checkbox';
        check.checked = !!lst.selected;
        check.addEventListener('change', (e) => {
          lst.selected = e.target.checked;
          renderGoogleTasksPreview();
        });

        const nameSpan = document.createElement('span');
        nameSpan.style.fontSize = '0.86rem';
        nameSpan.style.fontWeight = '600';
        nameSpan.style.color = 'var(--text-color)';
        nameSpan.textContent = lst.title;

        titleWrap.appendChild(check);
        titleWrap.appendChild(nameSpan);

        const badgeWrap = document.createElement('div');
        badgeWrap.style.display = 'flex';
        badgeWrap.style.alignItems = 'center';
        badgeWrap.gap = '8px';

        const badge = document.createElement('span');
        badge.className = 'folder-badge';
        badge.style.fontFamily = 'var(--font-mono)';
        badge.style.fontSize = '0.74rem';
        badge.style.color = lst.uncompletedCount > 0 ? 'var(--accent-primary)' : 'var(--meta-text)';
        badge.textContent = onlyUncompleted
          ? `${lst.uncompletedCount} 件待辦`
          : `${lst.uncompletedCount} 待辦 / ${lst.completedCount} 完成`;

        const togglePreviewBtn = document.createElement('button');
        togglePreviewBtn.type = 'button';
        togglePreviewBtn.className = 'btn-secondary';
        togglePreviewBtn.style.padding = '2px 6px';
        togglePreviewBtn.style.fontSize = '0.7rem';
        togglePreviewBtn.textContent = '預覽';

        badgeWrap.appendChild(badge);
        badgeWrap.appendChild(togglePreviewBtn);

        headerRow.appendChild(titleWrap);
        headerRow.appendChild(badgeWrap);
        card.appendChild(headerRow);

        // 預覽任務列表 (預設收合)
        const previewBox = document.createElement('div');
        previewBox.className = 'google-list-tasks-preview';
        previewBox.style.display = 'none';
        const displayTasks = onlyUncompleted ? lst.uncompletedTasks : lst.allTasks;
        if (displayTasks.length === 0) {
          previewBox.textContent = '此清單無符合條件的任務。';
        } else {
          previewBox.textContent = displayTasks.slice(0, 30).map((t, i) => {
            const statusTag = t.done ? '[已完成] ' : '';
            const dlTag = t.deadline ? ` #${t.deadline}` : '';
            const subPrefix = t.parentRawId ? '  └ [子任務] ' : '';
            return `${subPrefix || `${i + 1}. `}${statusTag}${t.text}${dlTag}`;
          }).join('\n') + (displayTasks.length > 30 ? `\n... 等共 ${displayTasks.length} 件` : '');
        }
        card.appendChild(previewBox);

        togglePreviewBtn.addEventListener('click', (e) => {
          e.stopPropagation();
          const isHidden = previewBox.style.display === 'none';
          previewBox.style.display = isHidden ? 'block' : 'none';
          togglePreviewBtn.textContent = isHidden ? '收合' : '預覽';
        });

        googleTaskListsContainer.appendChild(card);
      });

      if (importFileTotalSelectedCount) {
        importFileTotalSelectedCount.textContent = `共選取 ${totalSelectedTasks} 件`;
      }
    }

    function handleGoogleFileLoad(file) {
      if (!file) return;
      const reader = new FileReader();
      reader.onload = (event) => {
        const text = event.target.result;
        const lists = parseGoogleTasksStructure(text);
        if (lists && lists.length > 0) {
          currentParsedGoogleLists = lists;
          if (importFileName) importFileName.textContent = file.name;
          if (googleTasksParsedContainer) googleTasksParsedContainer.style.display = 'flex';
          renderGoogleTasksPreview();
          showToast(`已成功讀取 Google Tasks 檔案，共 ${lists.length} 個清單`);
        } else {
          // 若非 Google Tasks 多清單 JSON，直接填入純文字模式
          switchImportTab('text');
          importTextArea.value = text;
          updateImportCountPreview();
          showToast(`已載入純文字檔案「${file.name}」`);
        }
      };
      reader.readAsText(file);
    }

    // 點擊與拖放上傳
    if (importDropzone && inputGoogleTaskFile) {
      importDropzone.addEventListener('click', () => {
        inputGoogleTaskFile.click();
      });
      inputGoogleTaskFile.addEventListener('change', (e) => {
        if (e.target.files && e.target.files[0]) {
          handleGoogleFileLoad(e.target.files[0]);
          inputGoogleTaskFile.value = '';
        }
      });

      importDropzone.addEventListener('dragover', (e) => {
        e.preventDefault();
        importDropzone.classList.add('dragover');
      });
      importDropzone.addEventListener('dragleave', () => {
        importDropzone.classList.remove('dragover');
      });
      importDropzone.addEventListener('drop', (e) => {
        e.preventDefault();
        importDropzone.classList.remove('dragover');
        if (e.dataTransfer.files && e.dataTransfer.files[0]) {
          handleGoogleFileLoad(e.dataTransfer.files[0]);
        }
      });
    }

    if (btnSelectAllLists) {
      btnSelectAllLists.addEventListener('click', () => {
        if (currentParsedGoogleLists) {
          currentParsedGoogleLists.forEach(l => l.selected = true);
          renderGoogleTasksPreview();
        }
      });
    }

    if (btnDeselectAllLists) {
      btnDeselectAllLists.addEventListener('click', () => {
        if (currentParsedGoogleLists) {
          currentParsedGoogleLists.forEach(l => l.selected = false);
          renderGoogleTasksPreview();
        }
      });
    }

    if (importFileOnlyUncompleted) {
      importFileOnlyUncompleted.addEventListener('change', () => {
        renderGoogleTasksPreview();
      });
    }

    function updateImportCountPreview() {
      const text = importTextArea ? importTextArea.value : '';
      if (!text.trim()) {
        if (importNotice) importNotice.textContent = '';
        return;
      }
      const parsed = parseBatchInput(text, true);
      const subtaskCount = parsed.filter(p => p.isSubtask).length;
      const parentCount = parsed.length - subtaskCount;
      if (importNotice) {
        if (subtaskCount > 0) {
          importNotice.textContent = `偵測到 ${parentCount} 件主要任務，包含 ${subtaskCount} 件縮排子步驟`;
        } else {
          importNotice.textContent = `偵測到 ${parsed.length} 件任務`;
        }
      }
    }

    if (importTextArea) {
      importTextArea.addEventListener('input', updateImportCountPreview);
    }

    function safeOn(id, event, handler) {
      const el = document.getElementById(id);
      if (el) el.addEventListener(event, handler);
      return el;
    }

    safeOn('btnOpenImport', 'click', () => {
      const modal = document.getElementById('modalImport');
      if (modal) modal.style.display = 'flex';
      if (activeImportTab === 'text' && importTextArea) {
        setTimeout(() => importTextArea.focus(), 80);
      }
    });
    safeOn('btnCloseImport', 'click', () => {
      const modal = document.getElementById('modalImport');
      if (modal) modal.style.display = 'none';
    });
    safeOn('btnCancelImport', 'click', () => {
      const modal = document.getElementById('modalImport');
      if (modal) modal.style.display = 'none';
    });

    // 智慧 Google Tasks 結構化匯入（保留完成狀態、所屬工作桌、子任務層級與屬性）
    function importStructuredGoogleTasks(tasksToImport) {
      if (!tasksToImport || tasksToImport.length === 0) return { added: 0, updated: 0 };

      let updatedCount = 0;
      let addedCount = 0;

      // 建立原始 ID 對應至系統項目 ID 之對照表
      const idMap = new Map();
      const parentTasks = [];
      const subTasks = [];

      tasksToImport.forEach(task => {
        if (task.parentRawId) {
          subTasks.push(task);
        } else {
          parentTasks.push(task);
        }
      });

      // 內部執行單項任務匯入
      function processSingleTask(task, resolvedParentId = null) {
        // 判定目標分類
        let targetBucket = 'inbox';
        const lt = (task.listTitle || '').toLowerCase();
        if (lt.includes('今日') || lt.includes('今天') || lt.includes('today')) {
          targetBucket = 'today';
        } else if (lt.includes('這週') || lt.includes('本週') || lt.includes('week')) {
          targetBucket = 'week';
        } else if (lt.includes('保溫') || lt.includes('keep')) {
          targetBucket = 'keep';
        } else if (lt.includes('放生') || lt.includes('release')) {
          targetBucket = 'release';
        }

        // 若為子任務且母任務有特定工作桌，繼承母任務之 bucket
        if (resolvedParentId) {
          const parentItem = items.find(it => it.id === resolvedParentId);
          if (parentItem) {
            targetBucket = parentItem.bucket;
          }
        }

        // 檢查是否已存在相同的任務（僅以穩定 ID 或 rawId 匹配，絕對不以標題猜測合併）
        let existing = null;
        if (task.id) existing = items.find(it => it.id === task.id);
        if (!existing && task.rawId) {
          existing = items.find(it => it.rawId === task.rawId || it.id === `gt_${task.rawId}`);
        }

        let currentItemId = null;
        if (existing) {
          existing.done = !!task.done;
          existing.doneAt = task.done ? (task.doneAt || Date.now()) : null;
          if (task.deadline) existing.deadline = task.deadline;
          if (task.notes && !existing.notes) existing.notes = task.notes;
          if (resolvedParentId) existing.parentId = resolvedParentId;
          existing.quadrant = getComputedQuadrant(existing);
          existing.updatedAt = Math.max(existing.updatedAt || 0, task.updatedAt || Date.now());
          currentItemId = existing.id;
          updatedCount++;
        } else {
          const keywordType = guessTypeByKeywords(task.text);
          const itemSize = resolvedParentId ? 'micro' : guessSize(task.text, keywordType);
          const newItem = {
            id: task.id || generateId(),
            rawId: task.rawId || null,
            text: task.text,
            notes: task.notes || '',
            size: itemSize,
            bucket: targetBucket,
            isNow: false,
            done: !!task.done,
            doneAt: task.done ? (task.doneAt || Date.now()) : null,
            createdAt: task.updatedAt || Date.now(),
            updatedAt: task.updatedAt || Date.now(),
            typeId: keywordType,
            typeSource: keywordType ? 'rule' : 'ai',
            parentId: resolvedParentId,
            aiGenerated: false,
            deadline: task.deadline || null,
            manualQuadrant: null
          };
          newItem.quadrant = getComputedQuadrant(newItem);
          items.push(newItem);
          currentItemId = newItem.id;
          addedCount++;
        }

        // 登記到 idMap 便於子任務關聯
        if (task.rawId) idMap.set(task.rawId, currentItemId);
        if (task.id) idMap.set(task.id, currentItemId);
        return currentItemId;
      }

      // 第一階段：先建立或更新所有母任務
      parentTasks.forEach(t => processSingleTask(t, null));

      // 第二階段：關聯並建立子任務
      subTasks.forEach(t => {
        let parentId = null;
        if (t.parentRawId) {
          parentId = idMap.get(t.parentRawId) ||
                     idMap.get(`gt_${t.parentRawId}`) ||
                     items.find(it => it.rawId === t.parentRawId || it.id === `gt_${t.parentRawId}` || it.id === t.parentRawId)?.id || null;
        }
        processSingleTask(t, parentId);
      });

      // 第三階段：確保母任務與子任務完成狀態一致
      for (const it of items) {
        if (!it.parentId) {
          const subs = getSubtasks(it.id);
          if (subs.length > 0 && subs.every(s => s.done) && !it.done) {
            it.done = true;
            it.doneAt = Date.now();
          }
        }
      }

      saveItems();
      renderAll();
      return { added: addedCount, updated: updatedCount };
    }

    safeOn('btnDoImport', 'click', () => {
      if (activeImportTab === 'file' && currentParsedGoogleLists) {
        const onlyUncompleted = importFileOnlyUncompleted ? importFileOnlyUncompleted.checked : true;
        const selectedTasks = [];
        currentParsedGoogleLists.forEach(lst => {
          if (lst.selected) {
            const listItems = onlyUncompleted ? lst.uncompletedTasks : lst.allTasks;
            selectedTasks.push(...listItems);
          }
        });

        if (selectedTasks.length > 0) {
          const res = importStructuredGoogleTasks(selectedTasks);
          showToast(`已成功匯入 ${res.added} 件新任務，同步更新 ${res.updated} 件狀態！`);
          const modal = document.getElementById('modalImport');
          if (modal) modal.style.display = 'none';
        } else {
          showToast('請至少勾選一個具有任務的清單');
        }
      } else {
        const text = importTextArea ? importTextArea.value : '';
        const lines = parseBatchInput(text, true);
        if (lines.length > 0) {
          addItemsToInbox(lines);
          const subCount = lines.filter(l => l.isSubtask).length;
          const parentCount = lines.length - subCount;
          if (subCount > 0) {
            showToast(`已匯入 ${parentCount} 件主要任務，包含 ${subCount} 件子步驟`);
          } else {
            showToast(`已匯入 ${lines.length} 件項目至收集箱`);
          }
          const modal = document.getElementById('modalImport');
          if (modal) modal.style.display = 'none';
        } else {
          showToast('請輸入文字或選擇 Google Tasks 檔案');
        }
      }
    });

    // 設定 Modal 操作函式
    function openSettingsModal() {
      const modalSettings = document.getElementById('modalSettings');
      if (!modalSettings) return;

      const inputTodaySmall = document.getElementById('settingTodaySmallLimit');
      if (inputTodaySmall) inputTodaySmall.value = settings.todaySmallLimit || 3;
      const inputWeekMedLarge = document.getElementById('settingWeekMediumLargeLimit');
      if (inputWeekMedLarge) inputWeekMedLarge.value = settings.weekMediumLargeLimit || 3;
      applyPlatformVisibility();

      const settingThemeEl = document.getElementById('settingTheme');
      if (settingThemeEl) settingThemeEl.value = settings.theme;
      const safeTopVal = settings.safeTop || 56;
      const inputSafeTop = document.getElementById('settingSafeTop');
      const valSafeTopText = document.getElementById('settingSafeTopVal');
      if (inputSafeTop) inputSafeTop.value = safeTopVal;
      if (valSafeTopText) valSafeTopText.textContent = `${safeTopVal}px`;

      const settingIncludeKeepEl = document.getElementById('settingIncludeKeep');
      if (settingIncludeKeepEl) settingIncludeKeepEl.checked = settings.includeKeepInConsult;

      const settingSimpleModeEl = document.getElementById('settingSimpleMode');
      if (settingSimpleModeEl) settingSimpleModeEl.checked = !!settings.simpleMode;

      const settingFocusLockEl = document.getElementById('settingFocusLock');
      if (settingFocusLockEl) settingFocusLockEl.checked = settings.focusLockEnabled !== false;

      const settingNotificationsEl = document.getElementById('settingNotificationsEnabled');
      if (settingNotificationsEl) settingNotificationsEl.checked = settings.notificationsEnabled !== false;
      renderNotificationTimes();

      const settingPinLockEl = document.getElementById('settingPinLock');
      if (settingPinLockEl) settingPinLockEl.checked = !!settings.pinLock;
      const pinGroup = document.getElementById('pinInputGroup');
      if (pinGroup) pinGroup.style.display = settings.pinLock ? 'block' : 'none';
      const pinPassEl = document.getElementById('settingPinPass');
      if (pinPassEl) pinPassEl.value = '';

      // 更新 Android 守護狀態
      const androidStatusText = document.getElementById('androidGuardianStatusText');
      const androidStatusSub = document.getElementById('androidGuardianStatusSub');
      const btnOpenAccessibility = document.getElementById('btnOpenAndroidAccessibility');
      const androidBadge = document.getElementById('androidGuardianBadge');

      if (window.AndroidWidgetBridge && typeof window.AndroidWidgetBridge.isAccessibilityGranted === 'function') {
        const granted = window.AndroidWidgetBridge.isAccessibilityGranted();
        if (granted) {
          if (androidStatusText) androidStatusText.textContent = '守護中 (無障礙服務已啟用)';
          if (androidStatusSub) androidStatusSub.textContent = '專注時將自動攔截 YouTube、IG、TikTok 等分心 App';
          if (androidBadge) {
            androidBadge.textContent = '守護運作中';
            androidBadge.style.color = 'var(--accent-teal)';
            androidBadge.style.borderColor = 'rgba(45, 212, 191, 0.4)';
          }
          if (btnOpenAccessibility) {
            btnOpenAccessibility.style.display = 'inline-block';
            btnOpenAccessibility.textContent = '重新檢查';
          }
        } else {
          if (androidStatusText) androidStatusText.textContent = '尚未授權無障礙服務';
          if (androidStatusSub) androidStatusSub.textContent = '點擊前往手機設定開啟 TaskDesk 專注守護者權限';
          if (androidBadge) {
            androidBadge.textContent = '待授權';
            androidBadge.style.color = '#f59e0b';
            androidBadge.style.borderColor = 'rgba(245, 158, 11, 0.4)';
          }
          if (btnOpenAccessibility) {
            btnOpenAccessibility.style.display = 'inline-block';
            btnOpenAccessibility.textContent = '前往設定授權';
          }
        }
      } else {
        if (androidStatusText) androidStatusText.textContent = '未偵測到原生 Android 環境';
        if (androidStatusSub) androidStatusSub.textContent = '安裝下方 Android APK 即可享有系統級跨 App 鎖定守護';
        if (btnOpenAccessibility) btnOpenAccessibility.style.display = 'none';
      }

      updateGuardianTrustDashboard();
      requestGuardianExtensionStatus();
      modalSettings.style.display = 'flex';
    }

    safeOn('btnOpenAndroidAccessibility', 'click', () => {
      if (window.AndroidWidgetBridge && typeof window.AndroidWidgetBridge.openAccessibilitySettings === 'function') {
        window.AndroidWidgetBridge.openAccessibilitySettings();
      } else {
        showToast('目前非 Android App 環境');
      }
    });

    safeOn('btnTrustAndroidAction', 'click', () => {
      if (window.AndroidWidgetBridge && typeof window.AndroidWidgetBridge.openAccessibilitySettings === 'function') {
        window.AndroidWidgetBridge.openAccessibilitySettings();
      } else {
        showToast('目前非 Android App 環境');
      }
    });

    safeOn('btnToggleFocusGuardian', 'click', () => {
      settings.focusLockEnabled = settings.focusLockEnabled === false;
      settings.updatedAt = Date.now();
      saveSettings();
      updateGuardianTrustDashboard();
      updateFocusGuardStatusBadge();
      renderAll();
      showToast(settings.focusLockEnabled ? '已開啟站內專注鎖定' : '已關閉站內專注鎖定');
    });

    safeOn('btnOpenExtensionGuide', 'click', () => {
      showToast('瀏覽器擴充只會在 TaskDesk 網頁上接收專注狀態，專注時攔截您設定的分心網站；可在瀏覽器擴充功能管理頁停用。');
    });

    safeOn('btnClearGuardianToken', 'click', () => {
      if (!syncConfig.githubToken) return;
      if (!confirm('清除 GitHub Token？之後需要重新輸入才能使用 Gist 同步。')) return;
      syncConfig.githubToken = '';
      syncConfig.gistId = '';
      saveSyncConfig();
      updateSyncModalStatus();
      updateGuardianTrustDashboard();
      showToast('已清除本機 GitHub Token 與 Gist 綁定');
    });

    safeOn('btnTogglePinGuardian', 'click', () => {
      const pinToggle = document.getElementById('settingPinLock');
      if (pinToggle) {
        pinToggle.checked = !settings.pinLock;
        pinToggle.dispatchEvent(new Event('change'));
      }
      updateGuardianTrustDashboard();
      showToast('請在設定區輸入 PIN 並按「儲存設定」完成變更');
    });

    // 常駐設定按鈕 (桌面/手機均可直接點擊)
    safeOn('btnOpenSettings', 'click', openSettingsModal);
    const addNotificationTime = (settingKey) => {
      if (!Array.isArray(settings[settingKey])) settings[settingKey] = [];
      if (settings[settingKey].length >= 12) {
        showToast('每種提醒最多可設定 12 個時間');
        return;
      }
      settings[settingKey].push('10:00');
      renderNotificationTimes();
    };
    safeOn('btnAddNotificationTime', 'click', () => addNotificationTime('notificationTimes'));
    safeOn('btnAddRoutineNotificationTime', 'click', () => addNotificationTime('routineNotificationTimes'));
    safeOn('btnAddTodayTaskNotificationTime', 'click', () => addNotificationTime('todayTaskNotificationTimes'));
    safeOn('btnAddWeekTaskNotificationTime', 'click', () => addNotificationTime('weekTaskNotificationTimes'));

    const settingSafeTop = document.getElementById('settingSafeTop');
    if (settingSafeTop) {
      settingSafeTop.addEventListener('input', (e) => {
        const val = parseInt(e.target.value, 10);
        const valText = document.getElementById('settingSafeTopVal');
        if (valText) valText.textContent = `${val}px`;
        applySafeTop(val);
      });
    }

    safeOn('settingPinLock', 'change', (e) => {
      const pinGroup = document.getElementById('pinInputGroup');
      if (pinGroup) pinGroup.style.display = e.target.checked ? 'block' : 'none';
    });

    // Kairos Mode v2.0 控制項綁定
    safeOn('btnKairosDone', 'click', handleKairosDone);
    safeOn('btnKairosPause', 'click', handleKairosPause);
    safeOn('btnKairosResume', 'click', handleKairosResume);
    safeOn('btnKairosAbort', 'click', handleKairosAbort);
    safeOn('btnAbortTooLarge', 'click', () => executeAbort('TOO_LARGE'));
    safeOn('btnAbortPostpone', 'click', () => executeAbort('POSTPONE'));
    safeOn('btnAbortQuit', 'click', () => executeAbort('QUIT'));
    safeOn('btnAbortCancel', 'click', closeKairosAbortModal);
    safeOn('kairosbrainDumpClose', 'click', closeBrainDump);
    safeOn('btnResumeLastTask', 'click', () => {
      const item = getResumableFocusTask();
      if (!item) return;
      clearLastFocusState(item.id);
      setAsNow(item.id);
    });
    safeOn('btnDismissResumeTask', 'click', () => {
      if (!lastFocusState) return;
      lastFocusState.dismissedUntil = getNextLocalDayStart();
      saveLastFocusState();
      renderResumeTaskBar();
    });

    // 離開頁面時只保存明確已啟動的專注；不會把單純瀏覽工作桌視為未工作。
    window.addEventListener('pagehide', () => {
      const nowItem = items.find(item => item.isNow && !item.done);
      if (!nowItem || !activeFocusTaskId) return;
      syncKairosElapsedSeconds();
      updateLastFocusState(nowItem, captureKairosResumeNote());
      nowItem.isNow = false;
      nowItem.updatedAt = Date.now();
      saveItems();
      stopFocusTimer();
    });

    const brainDumpInput = document.getElementById('kairosbrainDumpInput');
    if (brainDumpInput) {
      brainDumpInput.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') {
          e.preventDefault();
          submitBrainDump();
        } else if (e.key === 'Escape') {
          e.preventDefault();
          closeBrainDump();
        }
      });
    }

    const resumeNoteInput = document.getElementById('kairosResumeNote');
    if (resumeNoteInput) {
      resumeNoteInput.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') {
          e.preventDefault();
          handleKairosResume();
        }
      });
    }

    // 統一關閉所有非主畫面覆蓋層 (Modals, Drawers, Nav Tools, Popups) 返回主工作桌
    function closeAllNonMainOverlays() {
      let closedSomething = false;

      // 1. 關閉所有彈出 Modal
      document.querySelectorAll('.modal-overlay').forEach(modal => {
        if (modal.style.display && modal.style.display !== 'none') {
          modal.style.display = 'none';
          closedSomething = true;
        }
      });

      // 2. 關閉桌上工具選單 (Nav Tools)
      const navToolsMenu = document.getElementById('navToolsMenu');
      if (navToolsMenu && navToolsMenu.style.display && navToolsMenu.style.display !== 'none') {
        closeNavTools();
        closedSomething = true;
      }

      // 3. 關閉所有底座抽屜
      const drawerOverlay = document.getElementById('drawerOverlay');
      if (drawerOverlay && (drawerOverlay.style.display === 'flex' || drawerOverlay.classList.contains('is-open'))) {
        closeDrawer();
        closedSomething = true;
      }
      const openDrawers = document.querySelectorAll('.drawer.open');
      if (openDrawers.length > 0) {
        openDrawers.forEach(drawer => drawer.classList.remove('open'));
        const backdrop = document.getElementById('drawerBackdrop');
        if (backdrop) backdrop.style.display = 'none';
        closedSomething = true;
      }

      // 4. 關閉浮動彈出選單
      document.querySelectorAll('.deadline-menu-popup, .context-menu-popup').forEach(popup => {
        popup.remove();
        closedSomething = true;
      });

      // 5. 關閉大腦暫存器
      const dump = document.getElementById('kairosbrainDump');
      if (dump && dump.style.display === 'block') {
        closeBrainDump();
        closedSomething = true;
      }

      // 6. 關閉任務後狀態評估卡片
      const checkin = document.getElementById('postTaskCheckin');
      if (checkin && checkin.style.display && checkin.style.display !== 'none') {
        closePostTaskCheckin();
        closedSomething = true;
      }

      return closedSomething;
    }

    // 全域大腦暫存器快捷鍵 (Ctrl/Cmd + K) 與 全域 ESC 返回主畫面
    window.addEventListener('keydown', (e) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        const activeTag = document.activeElement ? document.activeElement.tagName.toLowerCase() : '';
        const isEditingOther = (activeTag === 'input' || activeTag === 'textarea') &&
          document.activeElement.id !== 'kairosbrainDumpInput';

        if (!isEditingOther) {
          e.preventDefault();
          const dump = document.getElementById('kairosbrainDump');
          if (dump && dump.style.display === 'block') {
            closeBrainDump();
          } else {
            openBrainDump();
          }
        }
      } else if (e.key === 'Escape') {
        // 只要是非主畫面的選單/彈窗/抽屜，按 ESC 均可直接返回主畫面
        const closed = closeAllNonMainOverlays();
        if (closed) {
          e.preventDefault();
        }
      }
    });

    // 相容舊版按鈕
    safeOn('btnFocusComplete', 'click', handleKairosDone);
    safeOn('btnFocusUnlock', 'click', () => {
      const nowItem = items.find(it => it.isNow && !it.done);
      if (nowItem) {
        nowItem.isNow = false;
        nowItem.updatedAt = Date.now();
        stopFocusTimer();
        saveItems();
        renderAll();
        showToast('已暫停專注，解除鎖定。');
      }
    });

    safeOn('btnTogglePinShow', 'click', () => {
      const input = document.getElementById('settingPinPass');
      const btn = document.getElementById('btnTogglePinShow');
      if (!input || !btn) return;
      if (input.type === 'password') {
        input.type = 'text';
        btn.textContent = '隱藏';
      } else {
        input.type = 'password';
        btn.textContent = '顯示';
      }
    });

    const settingTheme = document.getElementById('settingTheme');
    if (settingTheme) {
      settingTheme.addEventListener('change', (e) => {
        applyTheme(e.target.value);
      });
    }

    safeOn('btnCloseSettings', 'click', () => {
      applyTheme(settings.theme);
      const modalSettings = document.getElementById('modalSettings');
      if (modalSettings) modalSettings.style.display = 'none';
    });

    safeOn('btnSaveSettings', 'click', async () => {
      const inputTodaySmall = document.getElementById('settingTodaySmallLimit');
      if (inputTodaySmall) {
        const val = parseInt(inputTodaySmall.value, 10);
        if (!isNaN(val) && val > 0) settings.todaySmallLimit = val;
      }
      const inputWeekMedLarge = document.getElementById('settingWeekMediumLargeLimit');
      if (inputWeekMedLarge) {
        const val = parseInt(inputWeekMedLarge.value, 10);
        if (!isNaN(val) && val > 0) {
          settings.weekMediumLargeLimit = val;
          settings.weekLimit = val;
        }
      }
      const settingThemeEl = document.getElementById('settingTheme');
      if (settingThemeEl) settings.theme = settingThemeEl.value;

      const inputSafeTop = document.getElementById('settingSafeTop');
      if (inputSafeTop) {
        const val = parseInt(inputSafeTop.value, 10);
        if (!isNaN(val)) {
          settings.safeTop = val;
          applySafeTop(settings.safeTop);
        }
      }

      const settingIncludeKeepEl = document.getElementById('settingIncludeKeep');
      if (settingIncludeKeepEl) settings.includeKeepInConsult = settingIncludeKeepEl.checked;

      const settingSimpleModeEl = document.getElementById('settingSimpleMode');
      if (settingSimpleModeEl) settings.simpleMode = settingSimpleModeEl.checked;

      const settingFocusLockEl = document.getElementById('settingFocusLock');
      if (settingFocusLockEl) settings.focusLockEnabled = settingFocusLockEl.checked;

      const settingNotificationsEl = document.getElementById('settingNotificationsEnabled');
      if (settingNotificationsEl) settings.notificationsEnabled = settingNotificationsEl.checked;
      const notificationKeys = ['notificationTimes', 'routineNotificationTimes', 'todayTaskNotificationTimes', 'weekTaskNotificationTimes'];
      notificationKeys.forEach(key => {
        const notificationTimes = Array.from(document.querySelectorAll(`.notification-time-input[data-notification-key="${key}"]`))
          .map(input => input.value)
          .filter(time => /^([01]\d|2[0-3]):[0-5]\d$/.test(time));
        settings[key] = [...new Set(notificationTimes)].slice(0, 12);
      });
      if (settings.notificationTimes.length === 0) settings.notificationTimes = ['10:00'];
      if (settings.notificationsEnabled) {
        const permissionGranted = await requestAndroidNotificationPermission();
        if (getLocalNotificationsPlugin() && !permissionGranted) {
          showToast('尚未取得通知權限，請在 Android 系統設定允許 Task Desk 通知');
        }
      }

      const settingPinLockEl = document.getElementById('settingPinLock');
      const isPinLocked = settingPinLockEl ? settingPinLockEl.checked : false;
      const pinPassEl = document.getElementById('settingPinPass');
      const newPin = pinPassEl ? pinPassEl.value.trim() : '';

      if (isPinLocked) {
        if (newPin) {
          settings.pinHash = await hashPin(newPin);
          settings.pinLock = true;
        } else if (settings.pinHash) {
          settings.pinLock = true;
        } else {
          showToast('請先輸入 PIN 解鎖密碼');
          return;
        }
      } else {
        settings.pinLock = false;
      }

      settings.updatedAt = Date.now();
      saveSettings();
      await syncAndroidNotifications();
      applyTheme(settings.theme);
      applyExperienceMode();
      applyPlatformVisibility();
      checkLockOnStartup();
      renderAll();
      const modalSettings = document.getElementById('modalSettings');
      if (modalSettings) modalSettings.style.display = 'none';
      showToast('設定已儲存');
    });

    // 密碼鎖定與解鎖事件
    safeOn('btnLockApp', 'click', lockApp);
    safeOn('formUnlock', 'submit', (e) => {
      e.preventDefault();
      unlockApp();
    });
    safeOn('btnDoUnlock', 'click', unlockApp);

    // 匯出 / 匯入 JSON
    safeOn('btnExportJson', 'click', exportBackupJson);
    const inputImportJson = document.getElementById('inputImportJson');
    safeOn('btnImportJsonTrigger', 'click', () => {
      if (inputImportJson) inputImportJson.click();
    });
    if (inputImportJson) {
      inputImportJson.addEventListener('change', (e) => {
        if (e.target.files && e.target.files[0]) {
          importBackupJson(e.target.files[0]);
          inputImportJson.value = '';
        }
      });
    }

    // 清除全部資料（兩階段確認）
    let clearConfirmPending = false;
    const btnClearAll = document.getElementById('btnClearAllData');
    if (btnClearAll) {
      btnClearAll.addEventListener('click', () => {
        if (!clearConfirmPending) {
          clearConfirmPending = true;
          btnClearAll.textContent = '確定要清除嗎？再點一次確認';
          setTimeout(() => {
            clearConfirmPending = false;
            btnClearAll.textContent = '清除全部資料';
          }, 4000);
        } else {
          items = [];
          saveItems();
          renderAll();
          const modalSettings = document.getElementById('modalSettings');
          if (modalSettings) modalSettings.style.display = 'none';
          clearConfirmPending = false;
          btnClearAll.textContent = '清除全部資料';
          showToast('已清空所有任務資料');
        }
      });
    }

    // Header /選單按鈕：跨裝置手動同步
    safeOn('btnOpenSync', 'click', () => {
      updateSyncModalStatus();
      const modalSync = document.getElementById('modalSync');
      if (modalSync) modalSync.style.display = 'flex';
      checkRemoteGistStatus(false);
    });
    safeOn('btnOpenSyncMobile', 'click', () => {
      updateSyncModalStatus();
      const modalSync = document.getElementById('modalSync');
      if (modalSync) modalSync.style.display = 'flex';
      checkRemoteGistStatus(false);
    });

    safeOn('btnCheckRemoteGist', 'click', () => checkRemoteGistStatus(true));
    safeOn('btnCloseSync', 'click', () => {
      const modalSync = document.getElementById('modalSync');
      if (modalSync) modalSync.style.display = 'none';
    });
    safeOn('btnCloseSyncFooter', 'click', () => {
      const modalSync = document.getElementById('modalSync');
      if (modalSync) modalSync.style.display = 'none';
    });
    safeOn('btnCloseCompletionTime', 'click', closeCompletionTimeEditor);
    safeOn('btnCancelCompletionTime', 'click', closeCompletionTimeEditor);
    const completionTimeForm = document.getElementById('completionTimeForm');
    if (completionTimeForm) {
      completionTimeForm.addEventListener('submit', event => {
        event.preventDefault();
        saveCompletionTime();
      });
    }

    // Gist 連線設定展開/收合
    const toggleConfigHeader = document.getElementById('syncToggleConfigHeader');
    const configBody = document.getElementById('syncConfigBody');
    const configChevron = document.getElementById('syncConfigChevron');
    if (toggleConfigHeader && configBody) {
      toggleConfigHeader.addEventListener('click', () => {
        const isHidden = configBody.style.display === 'none' || !configBody.style.display;
        configBody.style.display = isHidden ? 'flex' : 'none';
        if (configChevron) configChevron.style.transform = isHidden ? 'rotate(180deg)' : 'rotate(0deg)';
      });
    }

    // 顯示/隱藏 Token
    safeOn('btnToggleSyncTokenShow', 'click', () => {
      const input = document.getElementById('syncGithubToken');
      const btn = document.getElementById('btnToggleSyncTokenShow');
      if (!input || !btn) return;
      if (input.type === 'password') {
        input.type = 'text';
        btn.textContent = '隱藏';
      } else {
        input.type = 'password';
        btn.textContent = '顯示';
      }
    });

    // 儲存 Gist 設定
    safeOn('btnSaveSyncConfig', 'click', () => {
      const tokenInput = document.getElementById('syncGithubToken');
      const gistInput = document.getElementById('syncGistId');
      if (tokenInput) syncConfig.githubToken = tokenInput.value.trim();
      if (gistInput) syncConfig.gistId = gistInput.value.trim();
      saveSyncConfig();
      updateSyncModalStatus();
      showToast('Gist 連線設定已儲存');
    });

    // 自動搜尋 Gist 按鈕
    safeOn('btnAutoFindGist', 'click', async () => {
      if (!(await prepareGistAuth())) return;
      showToast('正在搜尋您的 GitHub Gist…');
      const found = await findUserExistingGist(syncConfig.githubToken.trim());
      if (found) {
        syncConfig.gistId = found;
        saveSyncConfig();
        updateSyncModalStatus();
        showToast(`已成功找到並綁定 Gist (${found.substring(0, 8)}…)！`);
      } else {
        showToast('在您的帳號中未找到現有備份。請直接點擊「智慧雙向合併」進行初次建立');
      }
    });

    // 複製 Gist ID 按鈕
    safeOn('btnCopyGistId', 'click', () => {
      const gistInput = document.getElementById('syncGistId');
      const gistId = syncConfig.gistId || (gistInput ? gistInput.value.trim() : '');
      if (!gistId) {
        showToast('目前尚無 Gist ID 可複製。請先點擊「上傳本機」或「智慧雙向合併」進行初次建立');
        return;
      }
      navigator.clipboard.writeText(gistId).then(() => {
        showToast('Gist ID 已複製！請在手機貼上此 ID 即可對齊同一雲端置物櫃');
      }).catch(() => {
        showToast(`Gist ID: ${gistId}`);
      });
    });

    // 同步操作按鈕
    safeOn('btnSafeSync', 'click', mergeWithGist);
    safeOn('btnToggleAdvancedSync', 'click', () => {
      const panel = document.getElementById('advancedSyncActions');
      const btn = document.getElementById('btnToggleAdvancedSync');
      if (!panel) return;
      const isHidden = panel.style.display === 'none' || !panel.style.display;
      panel.style.display = isHidden ? 'flex' : 'none';
      if (btn) btn.textContent = isHidden ? '收合進階操作' : '進階操作';
    });
    safeOn('btnSyncMerge', 'click', mergeWithGist);
    safeOn('btnSyncPush', 'click', pushToGist);
    safeOn('btnSyncPull', 'click', pullFromGist);
    safeOn('btnRestoreSyncSnapshot', 'click', restoreLastSyncSnapshot);

    // 裝置直傳碼
    safeOn('btnCopySyncCode', 'click', copySyncCode);
    const pasteArea = document.getElementById('syncCodePasteArea');
    safeOn('btnPasteSyncTrigger', 'click', () => {
      if (pasteArea) pasteArea.style.display = 'flex';
      const input = document.getElementById('syncCodeInput');
      if (input) input.focus();
    });
    safeOn('btnCancelPasteSync', 'click', () => {
      if (pasteArea) pasteArea.style.display = 'none';
    });
    safeOn('btnApplyPasteSync', 'click', () => {
      const input = document.getElementById('syncCodeInput');
      const val = input ? input.value : '';
      applySyncCode(val);
    });

    // 點擊 Modal 遮罩關閉
    document.querySelectorAll('.modal-overlay').forEach(overlay => {
      overlay.addEventListener('click', (e) => {
        if (e.target === overlay) {
          overlay.style.display = 'none';
        }
      });
    });

    // 背景分頁切換回復時，即時刷新真實專注秒數
    document.addEventListener('visibilitychange', () => {
      if (!document.hidden) refreshRoutineDay();
      if (!document.hidden && kairosSession.status === 'FOCUSING') {
        syncKairosElapsedSeconds();
        updateKairosTimerDisplay();
      }
    });
    window.addEventListener('focus', () => {
      refreshRoutineDay();
      if (kairosSession.status === 'FOCUSING') {
        syncKairosElapsedSeconds();
        updateKairosTimerDisplay();
      }
    });

    // 監聽 Focus Guardian Extension 連線訊號
    window.addEventListener('message', (event) => {
      if (event.source !== window || !event.data) return;
      if (event.data.type === 'TASKDESK_GUARDIAN_READY' || event.data.type === 'TASKDESK_GUARDIAN_PONG') {
        guardianExtensionOnline = true;
        updateFocusGuardStatusBadge();
        updateGuardianTrustDashboard();
      }
      if (event.data.type === 'TASKDESK_GUARDIAN_STATUS') {
        guardianExtensionOnline = !!event.data.installed;
        updateFocusGuardStatusBadge();
        updateGuardianTrustDashboard();
      }
    });
    try {
      window.postMessage({ type: 'TASKDESK_PING_GUARDIAN' }, window.location.origin);
      requestGuardianExtensionStatus();
    } catch (e) {}
  }

  // 啟動應用 (在瀏覽器環境下初始化)
  if (typeof window !== 'undefined' && typeof document !== 'undefined') {
    if (document.readyState === 'loading') {
      document.addEventListener('DOMContentLoaded', init);
    } else {
      init();
    }
  }

  // 匯出純函式引擎 (供 Node 測試與模組化呼叫)
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = SyncEngine;
  }
})();
