(function (root) {
  "use strict";

  const FIELD_TYPES = ["employeeId", "name", "email"];

  const FIELD_DISPLAY_NAMES = {
    name: "姓名",
    employeeId: "工号",
    email: "邮箱"
  };

  const DEFAULT_KEYWORDS = {
    name: [
      "姓名", "真实姓名", "员工姓名", "本人姓名", "填表人姓名", "参与者姓名",
      "联系人姓名", "中文姓名", "填报人", "名字",
      "fullname", "full name", "your name", "realname", "real name"
    ],
    employeeId: [
      "工号", "员工工号", "员工号", "员工编号", "职工号", "职工编号",
      "人员编号", "工作证号", "内网工号", "企业工号",
      "empid", "emp_id", "employeeid", "employee_id", "employee id",
      "staffid", "staff_id", "staff id", "jobnumber", "job_number",
      "workid", "work_id", "badge", "empno"
    ],
    email: [
      "邮箱", "电子邮箱", "电子邮件", "企业邮箱", "工作邮箱", "个人邮箱",
      "联系邮箱", "公司邮箱", "邮件地址",
      "email", "e-mail", "mail", "email address"
    ]
  };

  const NEGATIVE_UNIVERSAL = [
    "验证码", "图形验证", "短信验证", "校验码", "动态码", "captcha", "verifycode", "vcode", "smscode",
    "密码", "口令", "password", "passwd", "pwd", "搜索", "search", "查询"
  ];

  const NEGATIVE_BY_TYPE = {
    name: [
      "文件名", "文档名", "公司名", "公司名称", "企业名", "企业名称", "单位名", "单位名称",
      "部门名", "部门名称", "团队名", "项目名", "项目名称", "活动名", "活动名称",
      "问卷名", "问卷名称", "课程名", "学校名", "职位名", "岗位名", "产品名", "品牌名",
      "用户名", "账号名", "登录名", "微信昵称", "昵称", "推荐人", "紧急联系人",
      "邮箱", "工号", "编号", "手机", "电话", "地址"
    ],
    employeeId: [
      "手机", "手机号", "手机号码", "联系电话", "电话", "座机", "固话",
      "身份证", "证件号", "银行卡", "卡号", "邮政编码", "邮编", "zipcode", "postal",
      "订单号", "订单编号", "问卷编号", "流水号", "发票号", "快递单号",
      "qq号", "微信号", "年龄", "邮箱", "姓名"
    ],
    email: [
      "邮政编码", "邮编", "zipcode", "postal", "postcode", "姓名", "工号", "手机", "电话"
    ]
  };

  const NON_FILLABLE_INPUT_TYPES = new Set([
    "hidden", "submit", "button", "reset", "image", "file", "checkbox", "radio", "range", "color", "password"
  ]);

  const userEditedElements = typeof WeakSet !== "undefined" ? new WeakSet() : null;

  function cleanText(raw) {
    if (!raw || typeof raw !== "string") return "";
    return raw
      .replace(/[\r\n\t]+/g, " ")
      .replace(/\s+/g, " ")
      .trim();
  }

  function stripQuestionDecorators(text) {
    return cleanText(text)
      .replace(/^\*+\s*/, "")
      .replace(/^\d+\s*[.、．)\]]\s*/, "")
      .replace(/\*+$/, "")
      .replace(/[：:\s]+$/, "")
      .replace(/[（(]\s*(?:必填|选填|required|optional)\s*[)）]/gi, "")
      .trim();
  }

  function isElementVisible(el, doc) {
    if (!el || el.nodeType !== 1) return false;
    if (el.hidden) return false;
    const view = (doc && doc.defaultView) || (typeof window !== "undefined" ? window : null);

    let cur = el;
    while (cur && cur.nodeType === 1) {
      if (cur.hidden) return false;
      if (cur.style) {
        if (cur.style.display === "none" || cur.style.visibility === "hidden") {
          return false;
        }
      }
      if (view && typeof view.getComputedStyle === "function") {
        const cs = view.getComputedStyle(cur);
        if (cs.display === "none" || cs.visibility === "hidden" || cs.opacity === "0") {
          return false;
        }
      }
      cur = cur.parentElement;
    }

    if (view && !view.__WJX_TEST_ENV__ && typeof el.getBoundingClientRect === "function") {
      const rect = el.getBoundingClientRect();
      if (rect.width === 0 && rect.height === 0) return false;
    }
    return true;
  }

  function isFillableControl(el, doc) {
    if (!el || el.nodeType !== 1) return false;
    const tag = el.tagName.toLowerCase();
    if (tag === "input") {
      const t = (el.getAttribute("type") || "text").toLowerCase();
      if (NON_FILLABLE_INPUT_TYPES.has(t)) return false;
    } else if (tag === "textarea") {
      // allowed
    } else if (el.isContentEditable || el.getAttribute("contenteditable") === "true") {
      // allowed (e.g. WJX .textCont)
    } else {
      return false;
    }
    if (el.disabled || el.readOnly) return false;
    if (!isElementVisible(el, doc)) return false;
    return true;
  }

  function getTextExcludingControls(node) {
    if (!node) return "";
    const clone = node.cloneNode(true);
    const removeSel = "input, textarea, select, button, .topicnumber, .req, .errorMessage, script, style";
    if (clone.querySelectorAll) {
      clone.querySelectorAll(removeSel).forEach((n) => n.remove());
    }
    return cleanText(clone.textContent || "");
  }

  function getPrecedingInlineText(el) {
    const parts = [];
    let sib = el.previousSibling;
    let steps = 0;
    while (sib && steps < 4) {
      if (sib.nodeType === 3) {
        const t = cleanText(sib.textContent || "");
        if (t) parts.unshift(t);
      } else if (sib.nodeType === 1) {
        const tag = sib.tagName.toLowerCase();
        if (tag === "br" || tag === "input" || tag === "textarea") break;
        const t = getTextExcludingControls(sib);
        if (t && t.length <= 40) parts.unshift(t);
      }
      sib = sib.previousSibling;
      steps++;
    }
    return cleanText(parts.join(" "));
  }

  function getSelectorHint(el) {
    if (!el) return "";
    if (el.id) return "#" + el.id;
    if (el.name) return `${el.tagName.toLowerCase()}[name="${el.name}"]`;
    if (el.className && typeof el.className === "string") {
      const cls = el.className.trim().split(/\s+/).filter(Boolean).slice(0, 2);
      if (cls.length) return `${el.tagName.toLowerCase()}.${cls.join(".")}`;
    }
    return el.tagName.toLowerCase();
  }

  function extractFieldSignals(el, doc) {
    const labelParts = [];
    const subLabelParts = [];

    // 1. Standard <label for="id"> or wrapping <label>
    if (el.id && doc) {
      try {
        const escaped = (typeof CSS !== "undefined" && CSS.escape)
          ? CSS.escape(el.id)
          : el.id.replace(/([^\w-])/g, "\\$1");
        const forLabels = doc.querySelectorAll(`label[for="${escaped}"]`);
        forLabels.forEach((lb) => {
          const t = getTextExcludingControls(lb);
          if (t) subLabelParts.push(t);
        });
      } catch (_e) {
        // ignore selector edge cases
      }
    }
    const wrapLabel = el.closest("label");
    if (wrapLabel) {
      const t = getTextExcludingControls(wrapLabel);
      if (t) subLabelParts.push(t);
    }

    // 2. ARIA attributes
    const ariaLabel = cleanText(el.getAttribute("aria-label") || "");
    if (ariaLabel) subLabelParts.push(ariaLabel);
    const labelledBy = cleanText(el.getAttribute("aria-labelledby") || "");
    if (labelledBy && doc) {
      const texts = labelledBy
        .split(/\s+/)
        .map((id) => doc.getElementById(id))
        .filter(Boolean)
        .map((n) => getTextExcludingControls(n))
        .filter(Boolean);
      if (texts.length) subLabelParts.push(texts.join(" "));
    }

    // 3. WJX-specific container inspection (mobile /vm/ and PC /vj/)
    const wjxField = el.closest('.field[id^="div"], div[topic], .div_question[id^="div"]');
    let wjxPrimaryTitle = "";
    let wjxSubTitle = "";
    if (wjxField) {
      const titleEl = wjxField.querySelector(
        ".topichtml, .div_title_question, .field-label, .div_title_question_all"
      );
      if (titleEl) {
        wjxPrimaryTitle = stripQuestionDecorators(getTextExcludingControls(titleEl));
      }

      // Check how many visible inputs live in this WJX question
      const siblingInputs = Array.from(
        wjxField.querySelectorAll('input, textarea, [contenteditable="true"]')
      ).filter((n) => isFillableControl(n, doc));

      if (siblingInputs.length > 1) {
        // Multi-blank / matrix question: try sub-item label first
        const itemContainer = el.closest(".div_item, .ui-controlgroup, tr, li, .item, .textEdit");
        if (itemContainer && itemContainer !== wjxField) {
          const subEl = itemContainer.querySelector(".itemTitle, .label, th, td:first-child, label, .ui-field-label");
          if (subEl && !subEl.contains(el)) {
            wjxSubTitle = stripQuestionDecorators(getTextExcludingControls(subEl));
          } else {
            const pText = getPrecedingInlineText(itemContainer.classList.contains("textEdit") ? itemContainer : el);
            if (pText) wjxSubTitle = stripQuestionDecorators(pText);
          }
        }
        if (!wjxSubTitle) {
          const pText = getPrecedingInlineText(el);
          if (pText) wjxSubTitle = stripQuestionDecorators(pText);
        }
      }
      if (wjxPrimaryTitle) labelParts.push(wjxPrimaryTitle);
      if (wjxSubTitle) subLabelParts.push(wjxSubTitle);
    }

    // 4. Generic form item / table row / SPA container fallback
    if (!wjxField) {
      const itemBox = el.closest(
        ".el-form-item, .ant-form-item, .form-item, .form-group, .field-item, .question-item, [class*='question'], [class*='form-item'], tr, li, dl"
      );
      if (itemBox) {
        const inputsInBox = Array.from(
          itemBox.querySelectorAll('input, textarea, [contenteditable="true"]')
        ).filter((n) => isFillableControl(n, doc));

        if (inputsInBox.length <= 2) {
          const labelEl = itemBox.querySelector(
            ".el-form-item__label, .ant-form-item-label, .form-label, .question-title, .field-label, legend, th, dt, label, h1, h2, h3, h4, .title"
          );
          if (labelEl && !labelEl.contains(el)) {
            const t = stripQuestionDecorators(getTextExcludingControls(labelEl));
            if (t) labelParts.push(t);
          }
        }
      }
      const prevEl = el.previousElementSibling;
      if (prevEl && !prevEl.matches("input, textarea, select")) {
        const t = stripQuestionDecorators(getTextExcludingControls(prevEl));
        if (t && t.length <= 40) subLabelParts.push(t);
      }
      if (!subLabelParts.length) {
        const prevInline = stripQuestionDecorators(getPrecedingInlineText(el));
        if (prevInline && prevInline.length <= 40) subLabelParts.push(prevInline);
      }
      if (!labelParts.length && !subLabelParts.length && el.parentElement) {
        const parentText = stripQuestionDecorators(getTextExcludingControls(el.parentElement));
        if (parentText && parentText.length <= 50) labelParts.push(parentText);
      }
    }

    const placeholder = cleanText(el.getAttribute("placeholder") || "");
    const titleAttr = cleanText(el.getAttribute("title") || "");
    const dataLabel = cleanText(
      el.getAttribute("data-label") ||
      el.getAttribute("data-field") ||
      el.getAttribute("data-name") || ""
    );
    const nameAttr = cleanText(el.getAttribute("name") || "");
    const idAttr = cleanText(el.getAttribute("id") || "");
    const typeAttr = cleanText(el.getAttribute("type") || "").toLowerCase();
    const autocomplete = cleanText(el.getAttribute("autocomplete") || "").toLowerCase();
    const verifyAttr = cleanText(
      el.getAttribute("verify") ||
      (el.parentElement ? el.parentElement.getAttribute("verify") : "") || ""
    ).toLowerCase();

    const subLabel = cleanText(subLabelParts.join(" "));
    const primaryLabel = cleanText(labelParts.join(" "));
    const displayLabel = subLabel || primaryLabel || placeholder || dataLabel || titleAttr || nameAttr || idAttr || "未命名输入框";

    return {
      el,
      selectorHint: getSelectorHint(el),
      displayLabel: stripQuestionDecorators(displayLabel) || displayLabel,
      subLabel,
      primaryLabel,
      placeholder,
      titleAttr,
      dataLabel,
      nameAttr,
      idAttr,
      typeAttr,
      autocomplete,
      verifyAttr
    };
  }

  function normalizeForMatch(s) {
    return cleanText(s).toLowerCase();
  }

  function containsWordOrPhrase(haystack, keyword) {
    if (!haystack || !keyword) return false;
    const kw = keyword.toLowerCase().trim();
    if (!kw) return false;
    // CJK keywords can match cleanly via substring
    if (/[\u4e00-\u9fa5]/.test(kw)) {
      return haystack.includes(kw);
    }
    // ASCII keywords: avoid "mail" matching unrelated tokens like "thumbnail"
    const escaped = kw.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const re = new RegExp(`(?:^|[^a-z0-9])${escaped}(?:$|[^a-z0-9])`, "i");
    return re.test(haystack) || haystack === kw;
  }

  function mergeKeywords(customKeywords) {
    const merged = {};
    for (const type of FIELD_TYPES) {
      const base = DEFAULT_KEYWORDS[type] || [];
      const extra = (customKeywords && Array.isArray(customKeywords[type])) ? customKeywords[type] : [];
      const set = new Set();
      for (const kw of [...base, ...extra]) {
        const clean = cleanText(String(kw || "")).toLowerCase();
        if (clean) set.add(clean);
      }
      merged[type] = Array.from(set);
    }
    return merged;
  }

  function scoreSignalText(text, keywords, exactWeight, containWeight) {
    if (!text) return 0;
    const norm = stripQuestionDecorators(text).toLowerCase();
    if (!norm) return 0;
    let best = 0;
    for (const kw of keywords) {
      if (norm === kw) {
        best = Math.max(best, exactWeight);
      } else if (containsWordOrPhrase(norm, kw)) {
        // Shorter, tighter labels earn higher confidence
        const compactnessBonus = norm.length <= kw.length + 4 ? 12 : 0;
        best = Math.max(best, containWeight + compactnessBonus);
      }
    }
    return best;
  }

  function scoreFieldForType(signals, fieldType, keywordDict) {
    const keywords = keywordDict[fieldType] || [];
    const combinedVisible = normalizeForMatch(
      [signals.subLabel, signals.primaryLabel, signals.placeholder, signals.titleAttr, signals.dataLabel].join(" ")
    );
    const combinedAttr = normalizeForMatch([signals.nameAttr, signals.idAttr].join(" "));
    const allText = normalizeForMatch(combinedVisible + " " + combinedAttr);

    // Universal disqualifiers (captcha, password, search)
    for (const neg of NEGATIVE_UNIVERSAL) {
      if (containsWordOrPhrase(allText, neg)) {
        return -200;
      }
    }

    let score = 0;

    // 1. Structural / HTML5 / WJX verify signals
    if (fieldType === "email") {
      if (signals.typeAttr === "email") score += 125;
      if (signals.autocomplete === "email") score += 125;
      if (signals.verifyAttr.includes("email") || signals.verifyAttr.includes("邮件") || signals.verifyAttr.includes("邮箱")) {
        score += 125;
      }
    } else if (fieldType === "name") {
      if (signals.autocomplete === "name" || signals.autocomplete === "fullname") score += 115;
    } else if (fieldType === "employeeId") {
      if (["gh", "gonghao", "empid", "emp_id", "employeeid", "employee_id", "staffid", "staff_id", "workid", "jobnumber"].includes(signals.nameAttr.toLowerCase()) ||
          ["gh", "gonghao", "empid", "emp_id", "employeeid", "employee_id", "staffid", "staff_id", "workid", "jobnumber"].includes(signals.idAttr.toLowerCase())) {
        score += 95;
      }
    }

    // 2. Sub-label (multi-item) & primary question label & placeholder
    score = Math.max(
      score,
      scoreSignalText(signals.subLabel, keywords, 110, 82),
      scoreSignalText(signals.placeholder, keywords, 95, 74),
      scoreSignalText(signals.dataLabel, keywords, 95, 74),
      scoreSignalText(signals.titleAttr, keywords, 88, 68)
    );

    // Primary label: if subLabel exists and clearly specifies ANOTHER type, dampen primaryLabel bleed
    const primaryScore = scoreSignalText(signals.primaryLabel, keywords, 105, 78);
    if (!signals.subLabel || primaryScore > score) {
      score = Math.max(score, primaryScore);
    }

    // 3. Attribute name/id fallback (skip generic WJX q1/q2 unless it has semantic tokens)
    const attrScore = scoreSignalText(combinedAttr, keywords, 85, 62);
    score = Math.max(score, attrScore);

    // Extra shorthand attribute checks
    if (fieldType === "name" && /^(?:xm|xingming|name|username|realname|fullname)$/i.test(signals.nameAttr || signals.idAttr)) {
      score = Math.max(score, 72);
    }
    if (fieldType === "email" && /^(?:mail|email|user_email)$/i.test(signals.nameAttr || signals.idAttr)) {
      score = Math.max(score, 90);
    }

    // 4. Negative disambiguation penalties
    const negList = NEGATIVE_BY_TYPE[fieldType] || [];
    const targetCheckText = normalizeForMatch(
      [signals.subLabel || signals.primaryLabel, signals.placeholder, signals.dataLabel].join(" ")
    );
    let hasPositiveExact = keywords.some((kw) => stripQuestionDecorators(targetCheckText).toLowerCase() === kw);
    if (!hasPositiveExact) {
      for (const neg of negList) {
        if (containsWordOrPhrase(targetCheckText, neg)) {
          // Allow "员工姓名" even though "姓名" is the core positive keyword
          const strongPositive = (fieldType === "name" && targetCheckText.includes("姓名")) ||
            (fieldType === "employeeId" && (targetCheckText.includes("工号") || targetCheckText.includes("员工编号") || targetCheckText.includes("职工号"))) ||
            (fieldType === "email" && (targetCheckText.includes("邮箱") || targetCheckText.includes("email")));
          if (!strongPositive) {
            score -= 95;
            break;
          }
        }
      }
    }

    return score;
  }

  function scanFields(doc, customKeywords) {
    const targetDoc = doc || (typeof document !== "undefined" ? document : null);
    if (!targetDoc) return { candidatesCount: 0, matched: {}, detections: [] };

    const keywordDict = mergeKeywords(customKeywords);
    const rawElements = Array.from(
      targetDoc.querySelectorAll('input, textarea, [contenteditable="true"]')
    );
    const controls = rawElements.filter((el) => isFillableControl(el, targetDoc));

    const signalsList = controls.map((el, index) => ({
      index,
      signals: extractFieldSignals(el, targetDoc)
    }));

    const scoredPairs = [];
    for (const item of signalsList) {
      for (const fieldType of FIELD_TYPES) {
        const score = scoreFieldForType(item.signals, fieldType, keywordDict);
        if (score >= 45) {
          scoredPairs.push({
            index: item.index,
            fieldType,
            score,
            signals: item.signals
          });
        }
      }
    }

    // Sort highest score first; tie-break by earlier field in document
    scoredPairs.sort((a, b) => {
      if (b.score !== a.score) return b.score - a.score;
      return a.index - b.index;
    });

    const claimedInputs = new Set();
    const claimedTypes = new Set();
    const matched = {};
    const detections = [];

    for (const pair of scoredPairs) {
      if (claimedInputs.has(pair.index) || claimedTypes.has(pair.fieldType)) continue;
      claimedInputs.add(pair.index);
      claimedTypes.add(pair.fieldType);

      const el = pair.signals.el;
      const currentValue = el.isContentEditable ? cleanText(el.textContent || "") : (el.value || "");
      const info = {
        fieldType: pair.fieldType,
        fieldLabel: FIELD_DISPLAY_NAMES[pair.fieldType],
        labelText: pair.signals.displayLabel,
        selectorHint: pair.signals.selectorHint,
        score: pair.score,
        currentValue,
        autoFilledType: el.getAttribute("data-wjx-autofill-type") || "",
        el
      };
      matched[pair.fieldType] = info;
      detections.push(info);
    }

    // Sort detections in visual document order for clean display
    detections.sort((a, b) => {
      const ia = controls.indexOf(a.el);
      const ib = controls.indexOf(b.el);
      return ia - ib;
    });

    return {
      candidatesCount: controls.length,
      matched,
      detections
    };
  }

  function setNativeControlValue(el, value, doc, options) {
    const opts = options || {};
    const view = (doc && doc.defaultView) || (typeof window !== "undefined" ? window : null);

    try {
      el.focus({ preventScroll: true });
    } catch (_e) {
      // ignore focus failure in headless/hidden frames
    }

    if (el.isContentEditable || el.getAttribute("contenteditable") === "true") {
      el.textContent = value;
      const parentEdit = el.closest && el.closest(".textEdit");
      if (parentEdit) {
        parentEdit.classList.remove("initStyle");
      }
    } else {
      const tag = el.tagName.toLowerCase();
      const proto = tag === "textarea"
        ? (view && view.HTMLTextAreaElement ? view.HTMLTextAreaElement.prototype : HTMLTextAreaElement.prototype)
        : (view && view.HTMLInputElement ? view.HTMLInputElement.prototype : HTMLInputElement.prototype);
      const descriptor = Object.getOwnPropertyDescriptor(proto, "value");
      if (descriptor && typeof descriptor.set === "function") {
        descriptor.set.call(el, value);
      } else {
        el.value = value;
      }
    }

    const InputEv = (view && view.InputEvent) || (typeof InputEvent !== "undefined" ? InputEvent : Event);
    const Ev = (view && view.Event) || Event;
    const KeyEv = (view && view.KeyboardEvent) || (typeof KeyboardEvent !== "undefined" ? KeyboardEvent : Ev);
    const FocusEv = (view && view.FocusEvent) || (typeof FocusEvent !== "undefined" ? FocusEvent : Ev);

    try {
      el.dispatchEvent(new InputEv("input", { bubbles: true, cancelable: true, data: value, inputType: "insertText" }));
    } catch (_e) {
      el.dispatchEvent(new Ev("input", { bubbles: true }));
    }

    el.dispatchEvent(new Ev("change", { bubbles: true }));
    try {
      el.dispatchEvent(new KeyEv("keyup", { bubbles: true, key: "Unidentified" }));
    } catch (_e) {
      el.dispatchEvent(new Ev("keyup", { bubbles: true }));
    }

    if (opts.triggerBlurValidation !== false) {
      try {
        el.dispatchEvent(new FocusEv("blur", { bubbles: true }));
      } catch (_e) {
        el.dispatchEvent(new Ev("blur", { bubbles: true }));
      }
    }
  }

  function attachUserEditTracker(el) {
    if (!userEditedElements || el.__wjxTracked) return;
    el.__wjxTracked = true;
    el.addEventListener("input", (ev) => {
      if (ev && ev.isTrusted) {
        userEditedElements.add(el);
        el.removeAttribute("data-wjx-autofill-type");
      }
    });
  }

  function fillMatchedFields(scanResult, profile, options) {
    const opts = options || {};
    const doc = opts.doc || (typeof document !== "undefined" ? document : null);
    const overwrite = Boolean(opts.overwrite);
    const forceProfileChange = Boolean(opts.force);
    const results = [];

    if (!scanResult || !Array.isArray(scanResult.detections) || !profile) {
      return { filledCount: 0, skippedCount: 0, results };
    }

    for (const det of scanResult.detections) {
      const targetValue = cleanText(String(profile[det.fieldType] || ""));
      if (!targetValue) {
        results.push({
          fieldType: det.fieldType,
          fieldLabel: det.fieldLabel,
          labelText: det.labelText,
          selectorHint: det.selectorHint,
          status: "empty_profile_value"
        });
        continue;
      }

      const el = det.el;
      attachUserEditTracker(el);
      const currentVal = el.isContentEditable ? cleanText(el.textContent || "") : cleanText(el.value || "");
      const wasUserEdited = userEditedElements ? userEditedElements.has(el) : false;
      const wasAutoFilled = Boolean(el.getAttribute("data-wjx-autofill-type"));

      const canOverwrite =
        !currentVal ||
        overwrite ||
        (forceProfileChange && (!wasUserEdited || overwrite)) ||
        (wasAutoFilled && !wasUserEdited);

      if (!canOverwrite) {
        results.push({
          fieldType: det.fieldType,
          fieldLabel: det.fieldLabel,
          labelText: det.labelText,
          selectorHint: det.selectorHint,
          status: "skipped_existing",
          value: currentVal
        });
        continue;
      }

      setNativeControlValue(el, targetValue, doc, opts);
      el.setAttribute("data-wjx-autofill-type", det.fieldType);
      if (userEditedElements && forceProfileChange) {
        userEditedElements.delete(el);
      }

      results.push({
        fieldType: det.fieldType,
        fieldLabel: det.fieldLabel,
        labelText: det.labelText,
        selectorHint: det.selectorHint,
        status: "filled",
        value: targetValue
      });
    }

    return {
      filledCount: results.filter((r) => r.status === "filled").length,
      skippedCount: results.filter((r) => r.status === "skipped_existing").length,
      results
    };
  }

  function clearAutoFilledFields(doc) {
    const targetDoc = doc || (typeof document !== "undefined" ? document : null);
    if (!targetDoc) return 0;
    const els = targetDoc.querySelectorAll("[data-wjx-autofill-type]");
    let count = 0;
    els.forEach((el) => {
      setNativeControlValue(el, "", targetDoc, { triggerBlurValidation: true });
      el.removeAttribute("data-wjx-autofill-type");
      if (userEditedElements) userEditedElements.delete(el);
      count++;
    });
    return count;
  }


  function parseChineseDurationSeconds(text) {
    if (!text) return null;
    const m = text.match(/(?:(\d+)\s*天)?\s*(?:(\d+)\s*(?:小时|时|hours?))?\s*(?:(\d+)\s*(?:分|分钟|m))?\s*(\d+)\s*(?:秒|s)/i);
    if (!m) return null;
    const d = parseInt(m[1] || "0", 10);
    const h = parseInt(m[2] || "0", 10);
    const min = parseInt(m[3] || "0", 10);
    const sec = parseInt(m[4] || "0", 10);
    return d * 86400 + h * 3600 + min * 60 + sec;
  }

  function findFirstVisible(doc, selectors) {
    for (const sel of selectors) {
      const nodes = doc.querySelectorAll(sel);
      for (const el of nodes) {
        if (isElementVisible(el, doc)) return el;
      }
    }
    return null;
  }

  function detectCountdownState(doc) {
    const targetDoc = doc || (typeof document !== "undefined" ? document : null);
    if (!targetDoc) {
      return { active: false, leftSeconds: null, readyToEnter: false, message: "", targetTimeText: "" };
    }

    // WJX jqmobo2.js clones #divTip.innerHTML into #divWorkError and hides #divTip,
    // creating duplicate #divstarttime / #countdownHtml IDs in the DOM!
    // Always pick the VISIBLE node first (preferring #divWorkError).
    const startEl = findFirstVisible(targetDoc, [
      "#divWorkError #divstarttime",
      ".coverTip #divstarttime",
      "#divstarttime"
    ]);
    const countdownEl = findFirstVisible(targetDoc, [
      "#divWorkError #countdownHtml",
      ".coverTip #countdownHtml",
      "#countdownHtml"
    ]);
    const workErrorEl = targetDoc.querySelector("#divWorkError");
    const workErrorVisible = Boolean(workErrorEl && isElementVisible(workErrorEl, targetDoc));
    const tipEl = targetDoc.querySelector("#divTip");
    const tipVisible = Boolean(tipEl && isElementVisible(tipEl, targetDoc));

    const visibleContainer = startEl ||
      countdownEl ||
      (workErrorVisible && /开放|倒计时|距离开始|立即开始|尚未开始|Remaining Start/i.test(workErrorEl.textContent || "") ? workErrorEl : null) ||
      (tipVisible && /开放|倒计时|距离开始|立即开始|尚未开始|Remaining Start/i.test(tipEl.textContent || "") ? tipEl : null);

    if (!visibleContainer) {
      return { active: false, leftSeconds: null, readyToEnter: false, message: "", targetTimeText: "" };
    }

    const rawMsg = cleanText(
      (startEl ? startEl.textContent : "") ||
      (workErrorVisible && workErrorEl ? workErrorEl.textContent : "") ||
      visibleContainer.textContent || ""
    );

    const leftAttr = startEl ? startEl.getAttribute("left") : null;
    let leftSeconds = null;
    if (leftAttr !== null && leftAttr !== "" && !Number.isNaN(Number(leftAttr))) {
      leftSeconds = Math.max(0, parseInt(leftAttr, 10));
    }

    let readyToEnter = false;
    let enterButton = null;
    const btnSearchScope = countdownEl || startEl || (workErrorVisible ? workErrorEl : null) || visibleContainer;
    if (btnSearchScope) {
      const btns = btnSearchScope.querySelectorAll("a, button");
      for (const btn of btns) {
        if (!isElementVisible(btn, targetDoc)) continue;
        const btnText = cleanText(btn.textContent || "");
        const onclickStr = btn.getAttribute("onclick") || "";
        if (/立即开始|开始作答|进入问卷|立即填写|立即填报|点击刷新|刷新进入|Start/i.test(btnText) || onclickStr.includes("refreshWin")) {
          readyToEnter = true;
          enterButton = btn;
          leftSeconds = 0;
          break;
        }
      }
    }

    if (!readyToEnter && countdownEl) {
      const cdText = cleanText(countdownEl.textContent || "");
      const parsedFromCd = parseChineseDurationSeconds(cdText);
      if (parsedFromCd !== null) {
        leftSeconds = parsedFromCd;
      }
    }

    if (!readyToEnter && leftSeconds === null) {
      const parsed = parseChineseDurationSeconds(rawMsg);
      if (parsed !== null) leftSeconds = parsed;
    }

    const timeMatch = rawMsg.match(/(\d{4}[-/年]\d{1,2}[-/月]\d{1,2}[日\s]*\d{1,2}:\d{2}(?::\d{2})?)/);
    const targetTimeText = timeMatch ? timeMatch[1] : "";

    if (leftSeconds === null && !readyToEnter && targetTimeText) {
      const normDt = targetTimeText
        .replace(/[年月]/g, "-")
        .replace(/日/g, " ")
        .replace(/\//g, "-")
        .replace(/\s+/g, " ")
        .trim();
      const parsedMs = new Date(normDt.replace(" ", "T")).getTime();
      if (!Number.isNaN(parsedMs) && parsedMs > Date.now()) {
        leftSeconds = Math.ceil((parsedMs - Date.now()) / 1000);
      }
    }

    // Do not trigger false 00:00 countdown reloads on static waiting pages without a real timer
    if (leftSeconds === null && !readyToEnter) {
      return { active: false, leftSeconds: null, readyToEnter: false, message: rawMsg, targetTimeText };
    }

    return {
      active: true,
      leftSeconds,
      readyToEnter,
      enterButton,
      message: rawMsg,
      targetTimeText
    };
  }

  function detectCoverStartButton(doc) {
    const targetDoc = doc || (typeof document !== "undefined" ? document : null);
    if (!targetDoc) return null;
    const candidates = [
      targetDoc.querySelector("#cgstartbutton"),
      targetDoc.querySelector(".lxstartBtn"),
      targetDoc.querySelector("#divFengMian .button"),
      targetDoc.querySelector("#btnStart")
    ].filter(Boolean);
    for (const btn of candidates) {
      if (isElementVisible(btn, targetDoc)) {
        return btn;
      }
    }
    return null;
  }

  function findSubmitControl(doc) {
    const targetDoc = doc || (typeof document !== "undefined" ? document : null);
    if (!targetDoc) return null;

    // 1. WJX & explicit submit selectors first
    const prioritySelectors = [
      "#ctlNext",
      "#submit_button",
      ".submitbtn",
      ".submitbutton",
      'button[type="submit"]',
      'input[type="submit"]'
    ];
    for (const sel of prioritySelectors) {
      const nodes = targetDoc.querySelectorAll(sel);
      for (const el of nodes) {
        if (!el.disabled && isElementVisible(el, targetDoc)) {
          const text = cleanText(el.textContent || el.value || "");
          if (!/取消|重置|返回|上一步|cancel|reset|back/i.test(text)) {
            return el;
          }
        }
      }
    }

    // 2. Semantic visible button fallback for custom URLs
    const buttons = targetDoc.querySelectorAll('button, a.button, [role="button"], .btn, .el-button, .ant-btn');
    for (const el of buttons) {
      if (el.disabled || !isElementVisible(el, targetDoc)) continue;
      const text = cleanText(el.textContent || el.value || "");
      if (/^(?:提交|确认提交|立即提交|提交报名|提交问卷|提交表单|完成提交|保存并提交|submit|confirm)$/i.test(text)) {
        return el;
      }
    }

    return null;
  }

  function checkUnfilledRequiredFields(doc) {
    const targetDoc = doc || (typeof document !== "undefined" ? document : null);
    if (!targetDoc) return { ok: true, missingLabels: [] };

    const missingLabels = [];
    const seen = new Set();

    // Check WJX required question containers (.field[req="1"])
    const reqFields = targetDoc.querySelectorAll('.field[req="1"], .div_question[req="1"]');
    reqFields.forEach((field) => {
      if (!isElementVisible(field, targetDoc)) return;
      const titleEl = field.querySelector(".topichtml, .div_title_question, .field-label");
      const title = stripQuestionDecorators(getTextExcludingControls(titleEl)) || field.id || "必填项";

      const textControls = Array.from(field.querySelectorAll('input, textarea, [contenteditable="true"]'))
        .filter((el) => isFillableControl(el, targetDoc));

      if (textControls.length > 0) {
        const hasEmpty = textControls.some((el) => {
          const val = el.isContentEditable ? cleanText(el.textContent || "") : cleanText(el.value || "");
          return !val;
        });
        if (hasEmpty && !seen.has(title)) {
          seen.add(title);
          missingLabels.push(title);
        }
        return;
      }

      // Also check required choice controls (radio/checkbox/select)
      const choices = field.querySelectorAll('input[type="radio"], input[type="checkbox"]');
      if (choices.length > 0) {
        const anyChecked = Array.from(choices).some((c) => c.checked);
        if (!anyChecked && !seen.has(title)) {
          seen.add(title);
          missingLabels.push(title);
        }
      }
    });

    // Check standard HTML5 [required] controls
    const stdReq = targetDoc.querySelectorAll('input[required], textarea[required], [aria-required="true"]');
    stdReq.forEach((el) => {
      if (!isFillableControl(el, targetDoc)) return;
      const val = el.isContentEditable ? cleanText(el.textContent || "") : cleanText(el.value || "");
      if (!val) {
        const sig = extractFieldSignals(el, targetDoc);
        const label = sig.displayLabel || sig.selectorHint || "必填项";
        if (!seen.has(label)) {
          seen.add(label);
          missingLabels.push(label);
        }
      }
    });

    return {
      ok: missingLabels.length === 0,
      missingLabels
    };
  }

  function detectBlockingCaptcha(doc) {
    const targetDoc = doc || (typeof document !== "undefined" ? document : null);
    if (!targetDoc) return { blocked: false, reason: "" };

    // 1. Visible active captcha challenge overlays (Aliyun / NetEase Yidun / WJX smart captcha / Geetest)
    const overlaySelectors = [
      "#aliyunCaptcha-window-popup.window-show",
      "#aliyunCaptcha-window-popup",
      "#aliyunCaptcha-mask",
      ".aliyunCaptcha-box",
      ".yidun_popup",
      ".yidun_modal",
      ".yidun_panel",
      "#SM_BTN_1",
      ".nc_wrapper",
      ".geetest_panel",
      ".sm-pop-inner",
      "#rectMask"
    ];
    for (const sel of overlaySelectors) {
      const el = targetDoc.querySelector(sel);
      if (el && isElementVisible(el, targetDoc)) {
        return { blocked: true, reason: "弹出人机验证，请手动完成（通过后自动继续提交）" };
      }
    }

    // 1b. WJX embedded #captcha container when populated & visible
    const wjxCaptcha = targetDoc.querySelector("#captcha");
    if (wjxCaptcha && isElementVisible(wjxCaptcha, targetDoc) && wjxCaptcha.children && wjxCaptcha.children.length > 0) {
      return { blocked: true, reason: "检测到问卷星智能验证组件，请手动完成验证" };
    }

    // 2. Visible unfilled text captcha input
    const inputs = targetDoc.querySelectorAll('input[type="text"], input:not([type])');
    for (const el of inputs) {
      if (!isFillableControl(el, targetDoc)) continue;
      if (cleanText(el.value || "")) continue;
      const sig = extractFieldSignals(el, targetDoc);
      const all = normalizeForMatch([sig.displayLabel, sig.placeholder, sig.nameAttr, sig.idAttr].join(" "));
      if (/验证码|图形验证|短信验证|captcha|verifycode|vcode|yzm/i.test(all)) {
        return { blocked: true, reason: "检测到未填写的验证码输入框" };
      }
    }

    return { blocked: false, reason: "" };
  }

  function ensurePrivacyAgreementChecked(doc) {
    const targetDoc = doc || (typeof document !== "undefined" ? document : null);
    if (!targetDoc) return false;
    const wrap = targetDoc.querySelector("#sensitiveInfoWrap");
    const chk = targetDoc.querySelector("#checkxiexi");
    if (chk && (!wrap || isElementVisible(wrap, targetDoc)) && !chk.checked) {
      chk.click();
      if (!chk.checked) {
        chk.checked = true;
        chk.dispatchEvent(new Event("change", { bubbles: true }));
      }
      return true;
    }
    return false;
  }

  function detectPostSubmitState(doc) {
    const targetDoc = doc || (typeof document !== "undefined" ? document : null);
    if (!targetDoc) return { state: "clicked", message: "已点击提交" };

    const href = (targetDoc.location && targetDoc.location.href) || "";
    if (/completemobile|complete\.aspx|join\/complete/i.test(href)) {
      return { state: "submitted", message: "页面已跳转至提交完成页" };
    }

    const captcha = detectBlockingCaptcha(targetDoc);
    if (captcha.blocked) {
      return { state: "captcha_required", message: captcha.reason };
    }

    const valErr = targetDoc.querySelector("#ValError");
    if (valErr && isElementVisible(valErr, targetDoc)) {
      const msg = cleanText(valErr.textContent || "");
      if (msg) return { state: "validation_error", message: msg };
    }

    const fieldErrors = targetDoc.querySelectorAll(".errorMessage");
    for (const errEl of fieldErrors) {
      if (isElementVisible(errEl, targetDoc)) {
        const msg = cleanText(errEl.textContent || "");
        if (msg) return { state: "validation_error", message: msg };
      }
    }

    const bodyText = cleanText(targetDoc.body ? targetDoc.body.textContent : "").slice(0, 600);
    if (/您的答卷已经提交|提交成功|感谢您的参与|您已经填写过|已完成填报/i.test(bodyText)) {
      return { state: "submitted", message: "检测到页面提示提交成功" };
    }

    return { state: "clicked", message: "已触发提交，等待页面响应" };
  }


  async function simulateHumanClick(el, doc) {
    if (!el) return { ok: false };
    const targetDoc = doc || (typeof document !== "undefined" ? document : null);
    const view = (targetDoc && targetDoc.defaultView) || (typeof window !== "undefined" ? window : null);
    const wait = (ms) => new Promise((r) => setTimeout(r, ms));

    try {
      el.scrollIntoView({ behavior: "smooth", block: "center", inline: "center" });
    } catch (_e) {
      try { el.scrollIntoView(); } catch (_e2) {}
    }
    await wait(140);

    const rect = typeof el.getBoundingClientRect === "function"
      ? el.getBoundingClientRect()
      : { left: 10, top: 10, width: 80, height: 32 };

    const offsetX = rect.width > 4 ? rect.width * (0.4 + Math.random() * 0.2) : rect.width / 2;
    const offsetY = rect.height > 4 ? rect.height * (0.4 + Math.random() * 0.2) : rect.height / 2;
    const clientX = Math.round(rect.left + offsetX);
    const clientY = Math.round(rect.top + offsetY);
    const screenX = (view && typeof view.screenX === "number" ? view.screenX : 0) + clientX;
    const screenY = (view && typeof view.screenY === "number" ? view.screenY : 0) + clientY;

    const PtrEv = (view && view.PointerEvent) || (typeof PointerEvent !== "undefined" ? PointerEvent : null);
    const MouseEv = (view && view.MouseEvent) || MouseEvent;

    const baseMouseInit = {
      bubbles: true,
      cancelable: true,
      composed: true,
      view: view || undefined,
      clientX,
      clientY,
      screenX,
      screenY,
      button: 0
    };

    const basePointerInit = {
      ...baseMouseInit,
      pointerId: 1,
      pointerType: "mouse",
      isPrimary: true,
      width: 1,
      height: 1
    };

    const firePointer = (type, extra) => {
      if (!PtrEv) return;
      try {
        el.dispatchEvent(new PtrEv(type, { ...basePointerInit, ...(extra || {}) }));
      } catch (_e) {}
    };
    const fireMouse = (type, extra) => {
      try {
        el.dispatchEvent(new MouseEv(type, { ...baseMouseInit, ...(extra || {}) }));
      } catch (_e) {}
    };

    // 1. Hover approach
    firePointer("pointerover", { buttons: 0 });
    fireMouse("mouseover", { buttons: 0 });
    firePointer("pointerenter", { bubbles: false, buttons: 0 });
    fireMouse("mouseenter", { bubbles: false, buttons: 0 });
    firePointer("pointermove", { buttons: 0 });
    fireMouse("mousemove", { buttons: 0 });

    await wait(55 + Math.floor(Math.random() * 45));

    // Brief visual press feedback on button
    const prevOutline = el.style.outline;
    const prevTransform = el.style.transform;
    el.style.outline = "2px solid rgba(79, 70, 229, 0.55)";

    // 2. Press down
    firePointer("pointerdown", { buttons: 1, pressure: 0.5 });
    fireMouse("mousedown", { buttons: 1, detail: 1 });
    try { el.focus({ preventScroll: true }); } catch (_e) {}

    await wait(65 + Math.floor(Math.random() * 55));

    // 3. Release & single click (without calling el.click() again to avoid double-submit)
    el.style.outline = prevOutline;
    el.style.transform = prevTransform;
    firePointer("pointerup", { buttons: 0, pressure: 0 });
    fireMouse("mouseup", { buttons: 0, detail: 1 });
    fireMouse("click", { buttons: 0, detail: 1 });

    return { ok: true, clientX, clientY };
  }

  const exported = {
    FIELD_TYPES,
    FIELD_DISPLAY_NAMES,
    DEFAULT_KEYWORDS,
    isElementVisible,
    isFillableControl,
    extractFieldSignals,
    scoreFieldForType,
    scanFields,
    fillMatchedFields,
    clearAutoFilledFields,
    setNativeControlValue,
    detectCountdownState,
    detectCoverStartButton,
    findSubmitControl,
    checkUnfilledRequiredFields,
    detectBlockingCaptcha,
    ensurePrivacyAgreementChecked,
    detectPostSubmitState,
    simulateHumanClick
  };

  root.WJXSmartMatcher = exported;
  if (typeof module !== "undefined" && module.exports) {
    module.exports = exported;
  }
})(typeof globalThis !== "undefined" ? globalThis : self);

