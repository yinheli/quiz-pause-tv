const navToggle = document.querySelector<HTMLButtonElement>(".nav-toggle");
const siteNav = document.querySelector<HTMLElement>("#site-nav");
const siteHeader = document.querySelector<HTMLElement>(".site-header");

if (navToggle && siteNav && siteHeader) {
  const setNav = (open: boolean) => {
    navToggle.setAttribute("aria-expanded", String(open));
    navToggle.textContent = open ? "收起" : "菜单";
    siteNav.classList.toggle("is-open", open);
  };

  navToggle.addEventListener("click", () => {
    setNav(navToggle.getAttribute("aria-expanded") !== "true");
  });

  for (const link of siteNav.querySelectorAll<HTMLAnchorElement>("a")) {
    link.addEventListener("click", () => setNav(false));
  }

  document.addEventListener("keydown", (event) => {
    if (event.key === "Escape" && navToggle.getAttribute("aria-expanded") === "true") {
      setNav(false);
      navToggle.focus();
    }
  });

  document.addEventListener("click", (event) => {
    if (
      navToggle.getAttribute("aria-expanded") === "true" &&
      event.target instanceof Node &&
      !siteHeader.contains(event.target)
    ) {
      setNav(false);
    }
  });
}

const year = document.querySelector<HTMLElement>("#year");
if (year) year.textContent = String(new Date().getFullYear());

const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
const revealNodes = Array.from(document.querySelectorAll<HTMLElement>("[data-reveal]"));

if (!reducedMotion && revealNodes.length > 0 && "IntersectionObserver" in window) {
  document.documentElement.classList.add("reveal-ready");
  const revealObserver = new IntersectionObserver(
    (entries) => {
      for (const entry of entries) {
        if (!entry.isIntersecting) continue;
        entry.target.classList.add("is-visible");
        revealObserver.unobserve(entry.target);
      }
    },
    { threshold: 0.15, rootMargin: "0px 0px -6% 0px" },
  );
  for (const node of revealNodes) {
    revealObserver.observe(node);
  }
}

const quiz = document.querySelector<HTMLElement>("[data-quiz]");
const quizQuestion = quiz?.querySelector<HTMLElement>("[data-quiz-question]");
const quizSuccess = quiz?.querySelector<HTMLElement>("[data-quiz-success]");
const quizFeedback = quiz?.querySelector<HTMLElement>("[data-quiz-feedback]");
const quizReset = quiz?.querySelector<HTMLButtonElement>("[data-quiz-reset]");
const quizOptions = Array.from(quiz?.querySelectorAll<HTMLButtonElement>(".quiz-option") ?? []);

if (quiz && quizQuestion && quizSuccess && quizFeedback && quizReset && quizOptions.length > 0) {
  const clearMarks = () => {
    for (const option of quizOptions) {
      option.classList.remove("is-wrong", "is-right-hint");
    }
  };

  const showQuestion = () => {
    clearMarks();
    quizFeedback.textContent = "";
    quizSuccess.hidden = true;
    quizQuestion.hidden = false;
    quizOptions[0]?.focus();
  };

  for (const option of quizOptions) {
    option.addEventListener("click", () => {
      if (option.dataset.option === "correct") {
        clearMarks();
        quizFeedback.textContent = "";
        quizQuestion.hidden = true;
        quizSuccess.hidden = false;
        quizReset.focus();
        return;
      }

      clearMarks();
      option.classList.add("is-wrong");
      for (const candidate of quizOptions) {
        if (candidate.dataset.option === "correct") {
          candidate.classList.add("is-right-hint");
        }
      }
      quizFeedback.textContent =
        "没关系，正确答案是 5 根。3 加 2 等于 5，一共有 5 根胡萝卜。可以再试一次。";
      option.focus();
    });
  }

  quizReset.addEventListener("click", showQuestion);
}

const unlock = document.querySelector<HTMLElement>("[data-unlock]");
const unlockChips = Array.from(
  unlock?.querySelectorAll<HTMLButtonElement>("[data-unlock-minutes]") ?? [],
);
const unlockAction = unlock?.querySelector<HTMLButtonElement>("[data-unlock-action]");
const unlockStatus = unlock?.querySelector<HTMLElement>("[data-unlock-status]");
const unlockPill = unlock?.querySelector<HTMLElement>(".phone-status");

if (unlock && unlockChips.length > 0 && unlockAction && unlockStatus && unlockPill) {
  let minutes = 30;
  let state: "idle" | "active" | "ended" = "idle";

  const formatEnd = (duration: number) => {
    const total = 9 * 60 + 41 + duration;
    const hours = Math.floor(total / 60);
    const mins = total % 60;
    return `${hours}:${String(mins).padStart(2, "0")}`;
  };

  const paint = () => {
    for (const chip of unlockChips) {
      const selected = Number(chip.dataset.unlockMinutes) === minutes;
      chip.classList.toggle("is-selected", selected);
      chip.setAttribute("aria-pressed", String(selected));
    }

    unlockAction.classList.toggle("is-active", state === "active");
    unlockPill.classList.toggle("is-idle", state === "idle");
    unlockPill.classList.toggle("is-active", state === "active");
    unlockPill.classList.toggle("is-ended", state === "ended");

    if (state === "active") {
      unlockAction.textContent = "提前结束";
      unlockStatus.textContent = `已生效 · 至 ${formatEnd(minutes)}`;
    } else if (state === "ended") {
      unlockAction.textContent = `解除 ${minutes} 分钟`;
      unlockStatus.textContent = "已提前结束 · 已恢复孩子的规则";
    } else {
      unlockAction.textContent = `解除 ${minutes} 分钟`;
      unlockStatus.textContent = "选择时长后可解除";
    }
  };

  for (const chip of unlockChips) {
    chip.addEventListener("click", () => {
      minutes = Number(chip.dataset.unlockMinutes) || 30;
      if (state === "ended") state = "idle";
      paint();
    });
  }

  unlockAction.addEventListener("click", () => {
    if (state === "active") {
      state = "ended";
    } else {
      state = "active";
    }
    paint();
  });

  paint();
}
