// The time, renewed as each minute begins. After `useNow.ts` of the owner's Calendar app.

import { useEffect, useState } from "react";

const MINUTE = 60_000;

export function useNow(): number {
	const [now, setNow] = useState(Date.now);
	useEffect(() => {
		let timer: ReturnType<typeof setTimeout>;
		const wait = () => {
			timer = setTimeout(
				() => {
					setNow(Date.now());
					wait();
				},
				MINUTE - (Date.now() % MINUTE),
			);
		};
		wait();
		return () => clearTimeout(timer);
	}, []);
	return now;
}
