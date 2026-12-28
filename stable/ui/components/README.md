# Components

Use the interaction rules for a control without creating a view or opening a window.
The package depends only on the dX standard library.

[List box](listbox.dx) works out which rows to request from a large collection.
Partially visible rows count.
The end index is exclusive.
When a filter temporarily highlights a fallback, use `:reselect true` in `listbox/respond` to confirm that item on a click.
Pressing Up at the top still leaves the cursor alone.

```dx
(import listbox)

(test "a half-row scroll exposes a third row"
  (let rows (listbox/visible 10000 30 15 60)
    (and (= (get rows first) 0) (= (get rows end) 3))))
```

[Slider](slider.dx) and [scrub](scrub.dx) separate previews from committed values.
[Pane](pane.dx) chooses a split or a compact presentation when space is limited.
[Tabs](tabs.dx) keeps the active page by key during reordering.
[Command](command.dx) validates shortcut names.
[Controller](controller.dx) translates normalized controller samples into actions and handles repeats.

Run `dx test .` and `dx test --markdown .` in this directory.
