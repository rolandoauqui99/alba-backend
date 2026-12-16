import { ETABS_USINGS, ETABS_WINDOWS } from './etabsWindows.js';

/**
 * What photographs the section dialogs of the ETABS that is open, run by the PowerShell of Windows: nothing to install.
 * It talks to the buttons of ETABS themselves, never to the mouse or the keyboard, leaves every dialog with Cancel and
 * stops, pressing nothing more, at the first thing it does not expect.
 *
 * Arguments: a file with a wall on each line, the folder for the images, and a file whose existence asks it to stop.
 * It writes a line for each thing done, its parts parted by tabs: WALL name image image, ROW name label value,
 * MISSING name, STOPPED, FAIL message, DONE.
 */
export const SECTION_DIALOGS_SCRIPT = String.raw`param([string]$Walls, [string]$Folder, [string]$Stop)
[Console]::OutputEncoding = New-Object System.Text.UTF8Encoding $false
try { Add-Type -ReferencedAssemblies System.Drawing, UIAutomationClient, UIAutomationTypes, WindowsBase -TypeDefinition @'
${ETABS_USINGS}

public static class SectionDialogs {
  const string LIST = "Frame Properties", DATA = "Frame Section Property Data", PROPERTIES = "Frame Section Properties";
${ETABS_WINDOWS}

  static void OpenList(IntPtr main) {
    var define = Child(Child(AutomationElement.FromHandle(main), ControlType.MenuBar, null), ControlType.MenuItem, "Define");
    ((ExpandCollapsePattern)define.GetCurrentPattern(ExpandCollapsePattern.Pattern)).Expand(); Thread.Sleep(300);
    var sections = Child(define, ControlType.MenuItem, "Section Properties");
    ((ExpandCollapsePattern)sections.GetCurrentPattern(ExpandCollapsePattern.Pattern)).Expand(); Thread.Sleep(300);
    var frames = Child(sections, ControlType.MenuItem, "Frame Sections");
    // Invoked, it would not come back until the list is closed, and nothing of ETABS could be read meanwhile: its menu is
    // sent the click instead, at the place the item has in it.
    var place = frames.Current.BoundingRectangle; double x = place.X + place.Width / 2, y = place.Y + place.Height / 2;
    foreach (var menu in Windows().Where(window => window != main)) {
      RECT real, own;
      var before = SetThreadDpiAwarenessContext((IntPtr)(-4)); GetWindowRect(menu, out real);
      SetThreadDpiAwarenessContext((IntPtr)(-1)); GetWindowRect(menu, out own); SetThreadDpiAwarenessContext(before);
      if (x <= real.L || x >= real.R || y <= real.T || y >= real.B || Text(menu) != "") continue;
      double scale = (double)(own.R - own.L) / (real.R - real.L);
      var point = (IntPtr)(((int)((y - real.T) * scale) << 16) | (int)((x - real.L) * scale));
      PostMessage(menu, WM_MOUSEMOVE, IntPtr.Zero, point); Thread.Sleep(50);
      PostMessage(menu, WM_LBUTTONDOWN, (IntPtr)1, point); PostMessage(menu, WM_LBUTTONUP, IntPtr.Zero, point);
      WaitFor(LIST, true); return;
    }
    throw new Exception("No se pudo abrir «Frame Sections» en el menú de ETABS.");
  }

  static IEnumerable<string[]> Values(IntPtr dialog) {
    var grid = AutomationElement.FromHandle(dialog).FindFirst(TreeScope.Descendants, new PropertyCondition(AutomationElement.ControlTypeProperty, ControlType.Table));
    if (grid == null) yield break;
    foreach (AutomationElement row in grid.FindAll(TreeScope.Children, Condition.TrueCondition)) {
      var cells = new List<string>();
      foreach (AutomationElement cell in row.FindAll(TreeScope.Children, Condition.TrueCondition)) { object value; if (cell.TryGetCurrentPattern(ValuePattern.Pattern, out value)) cells.Add(((ValuePattern)value).Current.Value); }
      if (cells.Count == 2) yield return cells.ToArray();
    }
  }

  static void Photograph(IntPtr list, string wall, string folder, int number) {
    var group = Inside(list).First(child => Text(child) == "Properties");
    var box = Inside(group).First(child => Is(child, "LISTBOX")); var find = Inside(group).First(child => Is(child, "EDIT"));
    if (!Enumerable.Range(0, Ask(box, LB_GETCOUNT)).Any(index => Item(box, index) == wall)) { Say("MISSING", wall); return; }
    IntPtr result; Send(find, WM_SETTEXT, IntPtr.Zero, wall, 2, 3000, out result); Thread.Sleep(100);
    if (Item(box, Ask(box, LB_GETCURSEL)) != wall) throw new Exception("La lista de ETABS no eligió la sección " + wall + ".");
    Push(list, "Modify/Show Property...");
    var data = WaitFor(DATA, true); Thread.Sleep(250);
    var name = Inside(data).FirstOrDefault(child => Is(child, "EDIT") && Text(child) == wall);
    if (name == IntPtr.Zero) throw new Exception("ETABS abrió otra sección en lugar de " + wall + ".");
    // The name comes selected; it is read better when it is not.
    PostMessage(name, EM_SETSEL, IntPtr.Zero, IntPtr.Zero); Thread.Sleep(100);
    string first = Path.Combine(folder, number + "-1.png"), second = Path.Combine(folder, number + "-2.png");
    Photograph(data, first);
    if (!Inside(data).Any(child => Is(child, "BUTTON") && Text(child) == "Modify/Show Section Properties...")) { Cancel(DATA); Say("OTHER", wall); return; }
    Push(data, "Modify/Show Section Properties...");
    var properties = WaitFor(PROPERTIES, true); Thread.Sleep(250);
    if (!Inside(properties).Any(child => Text(child) == wall)) throw new Exception("ETABS mostró las propiedades de otra sección en lugar de " + wall + ".");
    Photograph(properties, second);
    foreach (var row in Values(properties)) Say("ROW", wall, row[0], row[1]);
    Cancel(PROPERTIES); Cancel(DATA);
    Say("WALL", wall, first, second);
  }

  public static void Run(string[] walls, string folder, string stop) {
    try {
      var main = Attach();
      var list = Dialog(LIST); var own = list == IntPtr.Zero;
      if (!IsWindowEnabled(own ? main : list)) throw new Exception("ETABS tiene una ventana abierta. Ciérrala y vuelve a exportar.");
      if (IsIconic(main)) { ShowWindowAsync(main, 9); Thread.Sleep(800); }
      if (own) { OpenList(main); list = Dialog(LIST); Thread.Sleep(250); }
      var stopped = false;
      for (var index = 0; index < walls.Length && !stopped; index++) { Photograph(list, walls[index], folder, index); stopped = File.Exists(stop); }
      if (own) Cancel(LIST);
      Say(stopped ? "STOPPED" : "DONE");
    } catch (Exception error) { Say("FAIL", error.Message); }
  }
}
'@
[SectionDialogs]::Run([System.IO.File]::ReadAllLines($Walls), $Folder, $Stop) }
catch { [Console]::WriteLine("FAIL${'`'}t" + ($_.Exception.Message -replace '\s+', ' ')) }
`;
