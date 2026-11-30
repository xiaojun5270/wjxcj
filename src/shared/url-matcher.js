(function (root) {
  "use strict";

  function stripHash(url) {
    if (!url || typeof url !== "string") return "";
    const idx = url.indexOf("#");
    return idx >= 0 ? url.slice(0, idx) : url;
  }

  function normalizeHttpInput(raw) {
    if (!raw || typeof raw !== "string") return "";
    const trimmed = raw.trim();
    if (!trimmed) return "";
    if (/^[a-zA-Z][a-zA-Z\d+\-.]*:/.test(trimmed)) return trimmed;
    if (trimmed.startsWith("*://")) return trimmed;
    if (trimmed.startsWith("//")) return "https:" + trimmed;
    return "https://" + trimmed;
  }

  function escapeRegExp(str) {
    return str.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  }

  function wildcardToRegExp(pattern) {
    let p = pattern.trim();
    if (!p) return null;
    if (!/^[a-zA-Z*]+:\/\//.test(p)) {
      p = "*://" + p;
    }
    // Support *://*.domain.com/path matching both domain.com and sub.domain.com
    const placeholderSub = "__WJX_WILDCARD_SUBDOMAIN__";
    p = p.replace("://*.", "://" + placeholderSub);
    let regexStr = "^" + escapeRegExp(p)
      .replace(/\\\*/g, ".*")
      .replace(/\\\?/g, ".") + "$";
    regexStr = regexStr.replace(placeholderSub, "(?:[^/]+\\.)?");
    if (regexStr.startsWith("^\\*:\\/\\/")) {
      regexStr = "^https?:\\/\\/" + regexStr.slice("^\\*:\\/\\/".length);
    } else if (regexStr.startsWith("^.*:\\/\\/")) {
      regexStr = "^https?:\\/\\/" + regexStr.slice("^.*:\\/\\/".length);
    }
    try {
      return new RegExp(regexStr, "i");
    } catch (_e) {
      return null;
    }
  }

  function matchSingleRule(url, rule) {
    if (!url || !rule || !rule.enabled || !rule.pattern) return false;
    const target = stripHash(url).trim();
    const targetLower = target.toLowerCase();
    const rawPattern = rule.pattern.trim();
    const matchType = rule.matchType || "prefix";

    if (!/^https?:\/\//i.test(target)) return false;

    switch (matchType) {
      case "exact": {
        const normPat = stripHash(normalizeHttpInput(rawPattern)).replace(/\/+$/, "").toLowerCase();
        const normTarget = targetLower.replace(/\/+$/, "");
        return normTarget === normPat;
      }
      case "prefix": {
        const normPat = stripHash(normalizeHttpInput(rawPattern)).toLowerCase();
        return targetLower.startsWith(normPat);
      }
      case "wildcard": {
        const re = wildcardToRegExp(rawPattern);
        return re ? re.test(target) : false;
      }
      case "contains": {
        return targetLower.includes(rawPattern.toLowerCase());
      }
      case "regex": {
        try {
          const re = new RegExp(rawPattern, "i");
          return re.test(target);
        } catch (_e) {
          return false;
        }
      }
      default:
        return false;
    }
  }

  function findMatchingRule(url, urlRules) {
    if (!Array.isArray(urlRules)) return null;
    for (const rule of urlRules) {
      if (matchSingleRule(url, rule)) {
        return rule;
      }
    }
    return null;
  }

  function resolveRuleLaunchUrl(rule) {
    if (!rule) return "";
    if (rule.launchUrl && /^https?:\/\//i.test(rule.launchUrl.trim())) {
      return rule.launchUrl.trim();
    }
    const p = (rule.pattern || "").trim();
    if (!p) return "";
    if (rule.matchType === "exact" || rule.matchType === "prefix") {
      return normalizeHttpInput(p);
    }
    if (!p.includes("*") && !p.includes("?") && /^https?:\/\//i.test(normalizeHttpInput(p))) {
      return normalizeHttpInput(p);
    }
    return "";
  }

  const exported = {
    stripHash,
    normalizeHttpInput,
    wildcardToRegExp,
    matchSingleRule,
    findMatchingRule,
    resolveRuleLaunchUrl
  };

  root.WJXUrlMatcher = exported;
  if (typeof module !== "undefined" && module.exports) {
    module.exports = exported;
  }
})(typeof globalThis !== "undefined" ? globalThis : self);
