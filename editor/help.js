// The editor's help: the guide (text, by topic) and the tour (one part of the screen at a time).
// The text is for the people who make levels, so it is in English like the rest of the editor; it follows editor/README.md.
// What the player sees in the game stays in Bulgarian and is quoted as it is („Браво!“, „Следващо ниво“).

/** The guide: one section per topic. `html` is trusted text written here. */
export const GUIDE = [
  {
    id: 'start',
    title: 'First steps',
    html: `
      <p>This is where Angle Kittens levels are made: a scene with a background, items with physics, invisible ground, goals for the kitten and events. Then you play the level right here.</p>
      <ol>
        <li><b>File → New scene</b>, or open one from the list in <b>File</b>.</li>
        <li>Pick a <b>background</b>: clicking the scene's name (the label above it) opens its settings on the right.</li>
        <li>Draw the <b>ground</b> with the line tool (L), where the kitten will stand.</li>
        <li>Drag <b>items</b> from the Items tab into the scene.</li>
        <li>Make some of them <b>goals</b> (in their settings: "Goal for the kitten").</li>
        <li>Press <b>▶</b> and try the level. <b>Save</b> (⌘S) when you are happy.</li>
      </ol>
      <p class="guide-note">Sliders have a "?" next to their name: point at the name to see what the setting means and which values are usual.</p>`,
  },
  {
    id: 'scene',
    title: 'The scene and the camera',
    html: `
      <p><b>The scene is the canvas.</b> Resize it by dragging the small squares on its frame. It can be bigger than the game screen.</p>
      <p><b>The camera</b> is the purple frame: as big as the game screen, 1170 × 540, one to one. It says where the level starts; move it by dragging its "Camera" label. In play it stays there until the kitten moves, then follows it: sideways and, in a scene taller than the camera, up and down. The scene can be taller (at least 540, set in the scene settings or by dragging its top or bottom edge); the camera is always 1170 × 540.</p>
      <p><b>Scene settings</b> (click the label with its name): name, description, size, background (fit, offset), colour behind the background, gravity, solid edges (left, right, bottom, top), jump strength and kitten size, and the level order.</p>
      <p><b>The view:</b> drag an empty spot or use the wheel to move it; ⌘ + wheel (or pinch) zooms; the button with the percentage shows the whole scene.</p>`,
  },
  {
    id: 'items',
    title: 'Items',
    html: `
      <p>The <b>Items</b> tab holds the pictures. Drag an item into the scene: it is not picked, so the tab stays and you can drop many one after another; click it in the scene to pick it. A click in the list shows its settings in the right panel (in place of the tab); a double click, in the list or on the item in the scene, opens the item's window.</p>
      <h4>Settings of a placed item (only this one, in this scene)</h4>
      <ul>
        <li>position, angle, size, <b>mirrored</b>;</li>
        <li><b>interactive</b>: turned off it is decoration only (a clock on the wall), with no body: everything passes through it. An item marked <b>Just background</b> (a rug) is decoration in every copy unless this is turned on;</li>
        <li><b>nailed here</b>: this item does not move, whatever its kind says;</li>
        <li><b>bonus</b>: hangs in the air, the kitten passes through and collects it;</li>
        <li><b>hidden at the start</b>: not there until the events show it;</li>
        <li><b>goal for the kitten</b>: touch or break;</li>
        <li><b>layer</b>: what is drawn over what.</li>
      </ul>
      <h4>The item's window (applies wherever it is used)</h4>
      <ul>
        <li><b>Kind:</b> "Static (like furniture)", "Falls and can be pushed", or <b>"Hanging and can be pushed"</b>: hangs on the brown nail you drag over the picture; it swings, and a hard hit knocks it down ("Force that knocks it off", 0 = never; "How much it swings").</li>
        <li><b>Friction, Bounce, Weight (density).</b></li>
        <li><b>Sounds like:</b> wood, soft, metal, glass, ceramic or cardboard: the sound when the kitten lands on the item, when it is knocked and when it breaks.</li>
        <li><b>Soft items</b> ("Sounds like": soft) sink a little under the kitten while playing. The fireplace burns, the curtains sway and the window has a view and lets the sun in, all by themselves.</li>
        <li><b>Evening</b> (in the scene's settings): it gets dark, only the lamps, the fire and the window give light.</li>
        <li><b>Stops the kitten:</b> the item as a little box with a checkbox on each side. A ticked side (solid green) stops the kitten; through an unticked one (dashed) it passes in front of the item. Only the top: a box or a shelf it lands on from any way, without hitting the edge. Top and the sides: a table it jumps onto from below. Other items always bump.</li>
        <li><b>Breaking:</b> "Breaks", "Strength" and "Breaks when the kitten hits it" (off by default: the kitten has to push it off so it falls and breaks). A broken item falls apart into pieces of its own picture.</li>
        <li><b>Areas for physics:</b> the green lines are the item's body. Area 1 is traced from the picture ("Detail" traces it again); "+ Area" adds another one, say the top of a sofa's back besides its seat. Click an area to edit it, drag the points; double click on a line adds a point, right click removes one; "Remove this area" deletes an added one.</li>
      </ul>`,
  },
  {
    id: 'ground',
    title: 'Ground and walls',
    html: `
      <p><b>Depth zone</b> (Z): drag a rectangle. On its dashed <b>1×</b> line (at first the ground) the kitten is its own size, at the top edge (far) smaller, at the bottom edge (near) bigger, so things placed higher look farther away and lower nearer. On a thing, where its picture starts at the bottom counts. When it jumps, its size changes smoothly towards where it will land. Only the picture changes size. Drag its label to move it, its edges and corners to resize.</p>
      <p>The background is only a picture: the kitten stands on <b>invisible ground</b>. The <b>line</b> tool (L): click places a point, dragging draws freely, double click or Enter finishes, Esc cancels.</p>
      <ul>
        <li><b>smooth (curves)</b> makes the line curvy;</li>
        <li><b>friction</b> and <b>bounce</b>;</li>
        <li><b>the kitten jumps through it from below</b> (on by default): from below the kitten passes and lands on top; from above and the sides it is solid;</li>
        <li><b>goal for the kitten</b>: the kitten has to land on it.</li>
      </ul>
      <p>Drag a point to move it; drag the line to move all of it. The button with the shapes in the toolbar shows the physics bodies.</p>`,
  },
  {
    id: 'goals',
    title: 'Goals, stars and bonuses',
    html: `
      <p>Each goal gives one star. <b>Touch</b> (yellow): the kitten has to land on it. <b>Break</b> (orange): the item has to break, however it happens.</p>
      <p>The <b>Goals</b> panel (the Goals button under the scene) shows all goals in order: ↑ ↓ change the order, ✕ removes a goal.</p>
      <ul>
        <li><b>in order:</b> only the goal whose turn it is gives a star;</li>
        <li><b>break only in order:</b> goals to break do not break before their turn;</li>
        <li><b>show only the current goal:</b> in play only its star shows;</li>
        <li><b>Level done at stars:</b> how many are needed for „Браво!“.</li>
      </ul>
      <p><b>Bonuses</b> (purple diamond) are counted separately and do not decide when the level is done.</p>`,
  },
  {
    id: 'characters',
    title: 'Characters',
    html: `
      <p>The <b>Characters</b> tab holds animated characters like the helper cat. A character has <b>states</b>: each is an animation of frames (several PNGs, or a sheet sliced into columns × rows), with frames per second and "loops".</p>
      <ul>
        <li><b>default</b> state: the one the character stands in;</li>
        <li><b>when talking</b>: plays while the character says something;</li>
        <li><b>controllable</b>: the player moves it; otherwise it does what the events say. Both are kittens with a body: they fall and get pushed; the player only cannot pick or move one that is not controllable.</li>
      </ul>
      <p>Drag the character into the scene; there it has a position, size, mirrored and a state at the start.</p>`,
  },
  {
    id: 'overlays',
    title: 'Overlays',
    html: `
      <p><b>Overlays</b> are a layer over the game, fixed to the screen: they do not move with the scene and have no physics. Frames, signs and a character that is always visible are made this way.</p>
      <ul>
        <li>Pick a picture with "From gallery"; a click puts it on the screen.</li>
        <li>The square at the bottom right stretches it (Shift keeps the proportion), the circle on top rotates it.</li>
        <li>The green line is the <b>surface</b> that can be stood on; the orange dot is the <b>character spot</b>.</li>
      </ul>
      <p>Overlays are selected and moved only while their tab is open; otherwise they are faded and out of the way.</p>`,
  },
  {
    id: 'events',
    title: 'Events',
    html: `
      <p><b>Events…</b> (in the Goals panel, or the Events button under the scene) opens the flowchart under the scene: what the characters say and do. It starts from "Level start"; [+] under a box adds a new one.</p>
      <ul>
        <li><b>Character → state:</b> "says" with a text (a bubble over the head) or another state for a few seconds;</li>
        <li><b>Wait:</b> a goal, a miss, a break, a bonus, "kitten touches" (anything, any copy of an item, or one thing, line or shape by name), "kitten comes near" (an item or a character and how many pixels; a dashed circle in the scene), seconds; "+ event" adds a branch;</li>
        <li><b>If:</b> misses, stars or bonuses at least n, or a goal taken; yes and no branches;</li>
        <li><b>Show / hide</b> an item, a character or an overlay;</li>
        <li><b>Tasks:</b> the tasks from the Tasks panel start here, then the events go on;</li>
        <li><b>Level complete.</b></li>
      </ul>
      <p>A branch that ends goes back to the nearest "Wait" above it.</p>`,
  },
  {
    id: 'tasks',
    title: 'Tasks',
    html: `
      <p>In the <b>Tasks</b> panel (the Tasks button under the scene) the helper asks the player for something, and the player answers with the paw (an angle, for now). Each task: what it asks, a condition (acute, right, obtuse, between … and …, exact), what happens <b>if yes</b> (who says what and which place the kitten jumps to) and <b>if no</b> (who says what; it waits for another try).</p>
      <p><b>Task points</b> are where the kitten stands; "Task point" adds a new one, and they are dragged in the scene. While the panel is open, the path of every jump shows: for the task you are filling in, with a band as wide as the kitten, so you can see what it will knock over.</p>
      <p>The tasks start from the "Tasks" box in the events, or with the level if there is no such box. After the last one the player controls the kitten alone.</p>`,
  },
  {
    id: 'play',
    title: 'Playing',
    html: `
      <p><b>▶</b> (or P) starts the level in an iPhone 13 frame at real size. ■ stops, ↺ (or R) starts over.</p>
      <p>The kitten is controlled with the <b>paw</b> at the left edge: drag it along the arc (big angles at the top, small at the bottom) and let go, and the kitten jumps. The strength is "Jump strength" in the scene settings. A link with only <code>?play</code> (no scene) opens the whole game: first "who plays" (name, birthday, their kitten), then the start screen and the settings; the kitten chosen there plays in every level. Quiet music plays (each level has its own key, speed and theme) and there are sounds: landing and knocking sound like the item ("Sounds like" in its window), the kitten purrs and meows; the speaker button at the top (or M) turns them off. Clicking the kitten pets it; clicking a bubble hides it, and clicking a character shows its last line again. Dragging over the scene moves the camera; once you grab the paw, it goes back to the kitten.</p>
      <p>The kitten is only stunned when it falls from high up. The stars and bonuses taken show at the top; with the needed stars „Браво!“ comes up with „Следващо ниво“, if there is a next level.</p>`,
  },
  {
    id: 'files',
    title: 'Levels, saving and folders',
    html: `
      <ul>
        <li><b>Save</b> (⌘S) writes the scene. The top shows whether there are unsaved changes.</li>
        <li><b>Level order</b> (its own tab on the right): which number the level is; „Следващо ниво“ after „Браво!“ follows this order.</li>
        <li><b>Download as folder (.zip)</b>: the level with the pictures it uses. <b>Open from folder (.zip)…</b> opens it as a new scene.</li>
        <li><b>Duplicate scene</b> and <b>Delete scene…</b> are in File.</li>
      </ul>`,
  },
  {
    id: 'keys',
    title: 'Keys',
    html: `
      <table class="guide-keys">
        <tr><td>V / L</td><td>select / ground</td></tr>
        <tr><td>P</td><td>play</td></tr>
        <tr><td>R</td><td>start over (in play)</td></tr>
        <tr><td>⌘Z / ⇧⌘Z</td><td>undo / redo</td></tr>
        <tr><td>⌘S</td><td>save</td></tr>
        <tr><td>⌘D</td><td>duplicate</td></tr>
        <tr><td>F</td><td>mirror</td></tr>
        <tr><td>Delete</td><td>remove</td></tr>
        <tr><td>arrows</td><td>move the selection (with Shift by 10)</td></tr>
        <tr><td>⌘] / ⌘[</td><td>up / down a layer (with Shift to the top / bottom)</td></tr>
        <tr><td>space + drag</td><td>moves the view</td></tr>
        <tr><td>⌘ + wheel</td><td>zooms</td></tr>
        <tr><td>Esc</td><td>closes the settings, stops playing</td></tr>
      </table>`,
  },
];

/**
 * The tour: one part of the screen at a time. `target` is a CSS selector (no target: the middle of the screen);
 * `prep` is asked of the editor before the step (open a tab, close the panels).
 */
export const TOUR = [
  { title: 'The level editor', text: 'A short tour: each step shows one part of the screen. Next with → or Enter, back with ←, Esc stops.', prep: 'home' },
  { target: '.topbar .menu-wrap', title: 'File', text: 'New scene, duplicate, save, download and open a level as a folder, and all the scenes to open.' },
  { target: '[data-act=play]', title: 'Play', text: 'Starts the level in a phone frame at real size (P). The kitten jumps with the paw at the left edge.' },
  { target: '[data-tool=select]', title: 'Select', text: 'Click selects, drag moves (V). The selection shows its settings in the right panel.' },
  { target: '[data-tool=line]', title: 'Ground', text: 'The invisible ground the kitten stands on (L): click places a point, drag draws, double click finishes.' },
  { target: '[data-tool=zone]', title: 'Depth zone', text: 'A rectangle (Z): the kitten is smaller at its top edge (far) and bigger at its bottom edge (near).' },
  { target: '[data-act=fit]', title: 'Zoom', text: 'How far it is zoomed; a click shows the whole scene. ⌘ + wheel zooms.' },
  { target: '[data-act=undo]', title: 'Undo and redo', text: '⌘Z and ⇧⌘Z.' },
  { target: '.toolbar label:has([data-opt=gravity])', title: 'Gravity', text: 'On: dropped items fall and settle by themselves, and the place where they stop is saved.' },
  { target: '.toolbar label:has([data-opt=bodies])', title: 'Bodies', text: 'Shows the physics bodies: exactly what the kitten touches.' },
  { target: '[data-act=save]', title: 'Save', text: 'Saves the scene (⌘S). Under the bar it says whether there are unsaved changes.' },
  { target: '[data-canvas]', title: 'The scene', text: 'The level\'s canvas. Drag its edges to resize it; the purple "Camera" frame says where the level starts.' },
  { target: '[data-scene-label]', title: 'Scene settings', text: 'Clicking the name opens the background, gravity, edges, jump strength and level order on the right.' },
  { target: '[data-items-panel]', title: 'Items', text: 'Drag an item into the scene. Click shows its settings, double click opens its window: kind, weight, breaking, outline.', prep: 'tab:items' },
  { target: '[data-items-panel]', title: 'Characters', text: 'Animated characters like the helper cat: states made of frames, which the events change.', prep: 'tab:characters' },
  { target: '[data-items-panel]', title: 'Overlays', text: 'A layer over the game, fixed to the screen: frames, signs, a character that is always visible.', prep: 'tab:overlays' },
  { target: '[data-dock-box=goals]', title: 'Goals', text: 'Under the scene: the kitten\'s goals in order, how many stars are needed and the "Events…" button for the level\'s flowchart.', prep: 'dock:goals' },
  { target: '[data-dock-box=tasks]', title: 'Tasks', text: 'Under the scene: the helper asks the player for an angle; a right answer sends the kitten to a task point. The jump\'s path shows in the scene.', prep: 'dock:tasks' },
  { target: '[data-help]', title: 'Hints', text: 'This always says what the tool you are using does.' },
  { target: '[data-act=help]', title: 'Help', text: 'From here you start the tour again and open the guide, ordered by topic.' },
];
