import { calendarPlugin } from "./plugin.ts";

/** The calendar's texts. How an automation stands and repeats is worded in status.ts. */
export const messages = calendarPlugin.messages({
	en: {
		app: "Calendar",
		tab: (name: string) => `Calendar · ${name}`,
		calendarOf: (day: string) => `Calendar, ${day}`,
		back: "Calendar",
		menu: "Everything planned",
		earlier: "Earlier",
		today: "Today",
		tomorrow: "Tomorrow",
		toPlan: "To plan",
		quiet: "Paused and done",
		fold: (group: string) => `Fold ${group}`,
		unplan: "Take off the calendar",
		create: "New automation",
		more: "Show more",
		empty: "Nothing planned yet",
		noTasks: "Tasks can't be shown: the Tasks plugin has to be on.",
		noAutomations:
			"Automations can't be shown: the Automation plugin has to be installed and on, and only this Pi's owners see them.",
	},
});
