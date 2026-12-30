// One choice among a few named values (a task's column, its priority, its length): Elanor's dropdown, which a
// keyboard and a phone work as well as a pointer. Closed when the page goes Back, as Pi's popups are.

import { Dropdown } from "@earendil-works/elanor-react";
import { usePopup } from "@earendil-works/pi-roam/v1/web";

export type Option<V extends string> = { readonly value: V; readonly label: string };

/**
 * The picker of `value` among `options`, named `label` for a screen reader; `quiet`: no fill until pointed at; `data`:
 * attributes for its button.
 */
export function Pick<V extends string>({
	label,
	value,
	options,
	onPick,
	quiet = false,
	disabled = false,
	data,
}: {
	readonly label: string;
	readonly value: V;
	readonly options: readonly Option<V>[];
	readonly onPick: (value: V) => void;
	readonly quiet?: boolean;
	readonly disabled?: boolean;
	readonly data?: Readonly<Record<`data-${string}`, string>>;
}) {
	const popup = usePopup();
	return (
		<Dropdown.Root<V>
			disabled={disabled}
			items={options}
			onOpenChange={popup.onOpenChange}
			onValueChange={(next) => {
				if (next !== null && next !== value) onPick(next);
			}}
			open={popup.open}
			value={value}
		>
			<Dropdown.Trigger aria-label={label} density="compact" variant={quiet ? "ghost" : "default"} {...data}>
				<Dropdown.Value />
				<Dropdown.Icon />
			</Dropdown.Trigger>
			<Dropdown.Portal>
				<Dropdown.Positioner>
					<Dropdown.Popup>
						<Dropdown.List>
							{options.map((option) => (
								<Dropdown.Item key={option.value} value={option.value}>
									<Dropdown.ItemText>{option.label}</Dropdown.ItemText>
									<Dropdown.ItemIndicator />
								</Dropdown.Item>
							))}
						</Dropdown.List>
					</Dropdown.Popup>
				</Dropdown.Positioner>
			</Dropdown.Portal>
		</Dropdown.Root>
	);
}
