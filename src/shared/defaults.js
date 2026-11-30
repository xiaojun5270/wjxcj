(function (root) {
  "use strict";

  const DEFAULT_TARGET_URL = "https://v.wjx.cn/vm/tghWxdt.aspx";

  const DEFAULT_PROFILES = [
    { id: "preset-1", label: "内置 01", name: "张伟", employeeId: "E10001", email: "zhangwei@company.com", enabled: true, builtin: true },
    { id: "preset-2", label: "内置 02", name: "李敏", employeeId: "E10002", email: "limin@company.com", enabled: true, builtin: true },
    { id: "preset-3", label: "内置 03", name: "王强", employeeId: "E10003", email: "wangqiang@company.com", enabled: true, builtin: true },
    { id: "preset-4", label: "内置 04", name: "刘洋", employeeId: "E10004", email: "liuyang@company.com", enabled: true, builtin: true },
    { id: "preset-5", label: "内置 05", name: "陈静", employeeId: "E10005", email: "chenjing@company.com", enabled: true, builtin: true },
    { id: "preset-6", label: "内置 06", name: "杨帆", employeeId: "E10006", email: "yangfan@company.com", enabled: true, builtin: true },
    { id: "preset-7", label: "内置 07", name: "赵敏", employeeId: "E10007", email: "zhaomin@company.com", enabled: true, builtin: true },
    { id: "preset-8", label: "内置 08", name: "黄磊", employeeId: "E10008", email: "huanglei@company.com", enabled: true, builtin: true },
    { id: "preset-9", label: "内置 09", name: "周婷", employeeId: "E10009", email: "zhouting@company.com", enabled: true, builtin: true },
    { id: "preset-10", label: "内置 10", name: "吴涛", employeeId: "E10010", email: "wutao@company.com", enabled: true, builtin: true },
    { id: "preset-11", label: "内置 11", name: "徐雯", employeeId: "E10011", email: "xuwen@company.com", enabled: true, builtin: true },
    { id: "preset-12", label: "内置 12", name: "孙浩", employeeId: "E10012", email: "sunhao@company.com", enabled: true, builtin: true },
    { id: "preset-13", label: "内置 13", name: "马丽", employeeId: "E10013", email: "mali@company.com", enabled: true, builtin: true }
  ];

  const DEFAULT_URL_RULES = [
    {
      id: "rule-wjx-activity",
      name: "活动问卷 (默认)",
      pattern: "https://v.wjx.cn/vm/tghWxdt.aspx",
      launchUrl: "https://v.wjx.cn/vm/tghWxdt.aspx",
      matchType: "prefix",
      enabled: true,
      isDefaultLaunch: true,
      builtin: true
    },
    {
      id: "rule-wjx-cn",
      name: "问卷星全站 (*.wjx.cn)",
      pattern: "*://*.wjx.cn/*",
      launchUrl: "https://v.wjx.cn/vm/tghWxdt.aspx",
      matchType: "wildcard",
      enabled: false,
      isDefaultLaunch: false,
      builtin: true
    },
    {
      id: "rule-wjx-top",
      name: "问卷星备用域 (*.wjx.top)",
      pattern: "*://*.wjx.top/*",
      launchUrl: "",
      matchType: "wildcard",
      enabled: false,
      isDefaultLaunch: false,
      builtin: true
    }
  ];

  const DEFAULT_CUSTOM_KEYWORDS = {
    name: [
      "姓名", "真实姓名", "员工姓名", "本人姓名", "填表人姓名",
      "参与者姓名", "联系人姓名", "中文姓名", "填报人", "名字",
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
      "邮箱", "电子邮箱", "电子邮件", "企业邮箱", "工作邮箱",
      "个人邮箱", "联系邮箱", "公司邮箱", "邮件地址",
      "email", "e-mail", "mail", "email address"
    ]
  };

  const DEFAULT_SETTINGS = {
    autoFillOnLoad: true,
    autoEnterCountdown: true,
    countdownBufferMs: 250,
    autoClickCoverStart: true,
    autoSubmitAfterFill: false,
    autoSubmitDelayMs: 350,
    autoSubmitJitterMs: 0,
    requireAllRequiredFilled: true,
    autoCheckPrivacyBox: true,
    autoFocusCaptchaTab: true,
    simulateHumanClick: true,
    debugLogging: true,
    bindStrategy: "sequential",
    strictOneToOne: true,
    defaultProfileId: "preset-1",
    allowAllUrls: false,
    showFloatingPill: true,
    observeDynamicDom: true,
    fillDelayMs: 180,
    triggerBlurValidation: true,
    overwriteFilledFields: false,
    openTabsInBackground: true,
    useMinimizedWindowForMultiOpen: false,
    theme: "light",
    customKeywords: JSON.parse(JSON.stringify(DEFAULT_CUSTOM_KEYWORDS))
  };

  const DEFAULT_SCHEDULE_TASK = {
    enabled: false,
    targetAt: null,
    targetTimeInput: "",
    mode: "preopen_then_refresh",
    preOpenLeadSec: 30,
    preOpened: false,
    preOpenedAt: null,
    url: DEFAULT_TARGET_URL,
    profileIds: ["preset-1", "preset-2", "preset-3"],
    autoSubmit: true,
    submitDelaySec: 0.5,
    submitJitterSec: 0,
    offsetMs: 0,
    staggerMs: 0,
    openInBackground: true,
    useMinimizedWindow: true,
    status: "idle",
    lastRunAt: null,
    lastSummary: ""
  };

  function cloneDefaults() {
    return {
      DEFAULT_TARGET_URL,
      profiles: JSON.parse(JSON.stringify(DEFAULT_PROFILES)),
      urlRules: JSON.parse(JSON.stringify(DEFAULT_URL_RULES)),
      settings: JSON.parse(JSON.stringify(DEFAULT_SETTINGS)),
      scheduleTask: JSON.parse(JSON.stringify(DEFAULT_SCHEDULE_TASK))
    };
  }

  const exported = {
    DEFAULT_TARGET_URL,
    DEFAULT_PROFILES,
    DEFAULT_URL_RULES,
    DEFAULT_CUSTOM_KEYWORDS,
    DEFAULT_SETTINGS,
    DEFAULT_SCHEDULE_TASK,
    cloneDefaults
  };

  root.WJXDefaults = exported;
  if (typeof module !== "undefined" && module.exports) {
    module.exports = exported;
  }
})(typeof globalThis !== "undefined" ? globalThis : self);
