// Plain-English phrases for library calls the reader recognises.
// One entry per line: names | kind | phrase. $0 is the first argument, $on the thing the call is made on.
// Names starting with a dot match a method on anything.
const parse = s => { const m = new Map(); for (const l of s.trim().split('\n')) { const [n, k, p] = l.split('|').map(x => x.trim()); for (const x of n.split(' ')) if (!m.has(x)) m.set(x, { kind: k, say: p }); } return m; };

const py = parse(`
print|print|prints a message
open|file|opens the file $0
len|calc|counts the items in $0
range|calc|makes a run of numbers
sorted|calc|sorts $0
sum|calc|adds up $0
min|calc|finds the smallest value
max|calc|finds the largest value
abs|calc|takes the size of $0, ignoring its sign
round|calc|rounds $0
zip|calc|pairs up items one by one
map|calc|applies something to every item
input|ask|asks the person at the keyboard for input
int|calc|turns $0 into a whole number
float|calc|turns $0 into a decimal number
str|calc|turns $0 into text
list tuple|calc|turns $0 into a list
dict|calc|makes a dictionary
set|calc|makes a set with no repeats
isinstance|calc|checks what type $0 is
setattr|state|stores a value on $0
getattr|calc|looks up a value on $0
sys.exit exit quit|exit|ends the program
json.load|read|reads JSON from $0
json.loads|calc|turns JSON text into data
json.dump|write|writes data as JSON
json.dumps|calc|turns data into JSON text
yaml.safe_load yaml.load|read|reads YAML settings
pickle.load|read|loads saved Python objects
pickle.dump|write|saves Python objects
csv.reader csv.DictReader|read|reads rows from a CSV file
csv.writer csv.DictWriter|write|gets ready to write CSV rows
os.path.join|calc|builds a file path
os.path.exists os.path.isfile os.path.isdir|calc|checks whether $0 exists
os.path.basename|calc|takes the file name from a path
os.makedirs os.mkdir|write|creates the folder $0
os.listdir|read|lists the files in $0
os.remove os.unlink|write|deletes the file $0
os.getenv os.environ.get|read|reads the setting $0 from the environment
os.system subprocess.run subprocess.call subprocess.check_call subprocess.check_output subprocess.Popen|process|starts another program
shutil.copy shutil.copy2 shutil.copyfile shutil.copytree|write|copies files
shutil.rmtree|write|deletes a whole folder
shutil.move|write|moves files
glob.glob|read|finds files matching a pattern
pathlib.Path Path|calc|makes a file path from $0
argparse.ArgumentParser|setup|prepares the command-line options
.add_argument|setup|adds the command-line option $0
.parse_args|setup|reads the options given on the command line
time.time time.perf_counter|calc|notes the current time
time.sleep|wait|waits for $0 seconds
datetime.now datetime.datetime.now|calc|gets the current date and time
random.seed numpy.random.seed|random|fixes the random numbers so runs can be repeated
random.random random.uniform random.randint random.choice random.shuffle random.sample|random|picks something at random
numpy.random.default_rng|random|creates a random-number generator
threading.Thread|process|prepares work to run in the background
logging.getLogger|setup|gets a logger for messages
logging.basicConfig|setup|sets up log messages
re.compile|calc|prepares a text pattern
re.match re.search re.fullmatch|calc|looks for a text pattern
re.findall re.finditer|calc|finds every match of a text pattern
re.sub|calc|replaces text that matches a pattern
copy.deepcopy copy.copy|calc|makes a copy of $0
numpy.array numpy.asarray|calc|turns $0 into a NumPy array
numpy.zeros numpy.zeros_like|calc|makes an array of zeros
numpy.ones numpy.ones_like|calc|makes an array of ones
numpy.full numpy.full_like|calc|makes an array filled with one value
numpy.empty|calc|makes an empty array to fill in
numpy.arange numpy.linspace|calc|makes evenly spaced numbers
numpy.logspace|calc|makes numbers evenly spaced on a log scale
numpy.meshgrid|calc|makes a coordinate grid
numpy.sum numpy.nansum|calc|adds up $0
numpy.mean numpy.nanmean numpy.average|calc|averages $0
numpy.median numpy.nanmedian|calc|finds the middle value of $0
numpy.std numpy.nanstd|calc|measures the spread of $0
numpy.sqrt|calc|takes the square root of $0
numpy.exp|calc|takes the exponential of $0
numpy.log numpy.log10 numpy.log2|calc|takes the logarithm of $0
numpy.abs|calc|takes the size of $0, ignoring sign
numpy.where|calc|picks values depending on a condition
numpy.clip|calc|keeps $0 within limits
numpy.min numpy.nanmin|calc|finds the smallest value in $0
numpy.max numpy.nanmax|calc|finds the largest value in $0
numpy.argmax|calc|finds the position of the largest value
numpy.argmin|calc|finds the position of the smallest value
numpy.percentile numpy.nanpercentile numpy.quantile|calc|finds a percentile of $0
numpy.histogram numpy.histogram2d|calc|counts values into histogram bins
numpy.concatenate numpy.stack numpy.vstack numpy.hstack|calc|joins arrays together
numpy.arccos numpy.arcsin numpy.arctan2 numpy.sin numpy.cos numpy.tan|calc|does trigonometry
random.Random|random|creates a random-number generator
pyhepmc.io.WriterAscii|write|gets ready to write a HepMC event file
numpy.isfinite numpy.isnan|calc|checks for missing or infinite values
numpy.unique|calc|finds the distinct values in $0
numpy.load numpy.loadtxt numpy.genfromtxt|read|loads numbers from $0
numpy.save numpy.savez numpy.savez_compressed numpy.savetxt|write|saves arrays to $0
numpy.dot numpy.matmul|calc|multiplies matrices
numpy.polyfit|fit|fits a polynomial
numpy.linalg.norm|calc|measures the length of a vector
numpy.linalg.inv|calc|inverts a matrix
scipy.optimize.curve_fit|fit|fits a curve to the data
scipy.optimize.minimize|fit|searches for the best values
pandas.read_csv|read|reads the table $0
pandas.read_parquet pandas.read_excel pandas.read_json|read|reads the table $0
pandas.DataFrame|calc|makes a table
pandas.concat|calc|joins tables together
pandas.merge|calc|matches up two tables
.to_csv .to_parquet .to_excel|write|saves the table to $0
.groupby|calc|groups rows by $0
.sort_values|calc|sorts rows by $0
.dropna|calc|drops rows with missing values
.fillna|calc|fills in missing values
.iterrows .itertuples|calc|goes through the table row by row
uproot.open|read|opens the ROOT file $0
uproot.recreate uproot.create|write|creates the ROOT file $0
.arrays|read|reads branches into arrays
.to_numpy|calc|converts to NumPy arrays
ROOT.TFile ROOT.TFile.Open|read|opens the ROOT file $0
ROOT.TCanvas|plot|creates a drawing canvas
ROOT.TH1F ROOT.TH1D|calc|creates a 1D histogram
ROOT.TH2F ROOT.TH2D|calc|creates a 2D histogram
ROOT.TF1|fit|defines a function for fitting or drawing
matplotlib.pyplot.figure matplotlib.pyplot.subplots|plot|starts a new figure
matplotlib.pyplot.show|plot|shows the figure
matplotlib.pyplot.close|plot|closes the figure
.plot|plot|draws a line
.scatter|plot|draws points
.hist .hist2d|plot|draws a histogram
.bar .barh|plot|draws bars
.imshow .pcolormesh .contourf|plot|draws an image or heatmap
.errorbar|plot|draws points with error bars
.fill_between|plot|shades an area
.axvline .axhline|plot|draws a reference line
.colorbar|plot|adds a colour scale
.legend|plot|adds a legend
.set_title .title|plot|sets the title
.set_xlabel .set_ylabel .xlabel .ylabel|plot|labels an axis
.set_xlim .set_ylim .xlim .ylim|plot|sets the axis range
.savefig|write|saves the figure to $0
.tight_layout|plot|tidies the figure layout
.draw_idle|plot|redraws the figure
.fit|fit|trains or fits $on
.fit_transform|fit|learns a transformation and applies it
.predict .predict_proba|ml|makes predictions with $on
.score|ml|scores $on
.transform|ml|applies a learned transformation
sklearn.model_selection.train_test_split|ml|splits the data into training and test sets
sklearn.metrics.accuracy_score sklearn.metrics.roc_auc_score sklearn.metrics.f1_score sklearn.metrics.confusion_matrix|ml|measures how good the predictions are
xgboost.XGBClassifier xgboost.XGBRegressor xgboost.DMatrix|ml|sets up an XGBoost model
torch.tensor torch.from_numpy|ml|makes a PyTorch tensor
torch.no_grad|ml|turns off training bookkeeping
torch.save|write|saves the model or tensor
torch.load|read|loads a saved model or tensor
torch.cat torch.stack|ml|joins tensors together
torch.sigmoid|ml|squashes values to between 0 and 1
torch.device|setup|chooses the processor to run on
.backward|ml|works out how to adjust the model
.zero_grad|ml|clears the previous adjustments
.load_state_dict|ml|loads saved model weights
.state_dict|ml|collects the model weights
cv2.imread PIL.Image.open|read|opens the image $0
cv2.imwrite|write|saves the image to $0
cv2.resize|calc|resizes an image
cv2.cvtColor|calc|changes the colour format of an image
cv2.connectedComponentsWithStats cv2.connectedComponents|calc|finds separate blobs in an image
cv2.GaussianBlur|calc|blurs an image
requests.get urllib.request.urlopen|net|downloads from $0
requests.post|net|sends data to $0
tkinter.Tk|gui|creates the main window
tkinter.Label tkinter.ttk.Label|gui|adds a text label
tkinter.Button tkinter.ttk.Button|gui|adds a button
tkinter.Entry tkinter.ttk.Entry|gui|adds a text box
tkinter.Frame tkinter.ttk.Frame|gui|adds a panel
tkinter.filedialog.askopenfilename|gui|asks the person to choose a file
tkinter.messagebox.showerror tkinter.messagebox.showinfo tkinter.messagebox.showwarning|gui|shows a message box
.mainloop|gui|shows the window and waits for the person to do things
.pack .grid .place|gui|puts $on in the window
.mpl_connect .bind|gui|sets what runs when the person does something
.after|gui|schedules something for later
pythia8.Pythia pythia8mc.Pythia|calc|creates a Pythia collision generator
.readString|setup|gives Pythia the setting $0
.get|calc|looks up $0 in $on
.clear|state|empties $on
.config .configure|gui|changes the settings of $on
.lower .upper|calc|changes the case of $on
.rename|calc|renames parts of $on
.set_index .reset_index|calc|changes how the rows of $on are labelled
.unstack .pivot|calc|turns rows into columns
.isin|calc|checks which items are in $0
.gauss .normal|random|draws a random number from a bell curve
.uniform .integers .choice|random|draws a random number
.open|file|opens the file $on
.add|state|adds $0 to $on
.sort|state|sorts $on
.remove .discard|state|removes $0 from $on
.set_visible|plot|shows or hides $on
.tolist|calc|turns $on into a plain list
.get_text .get_children|calc|reads $on
.winfo_screenwidth .winfo_screenheight|gui|measures the screen
.geometry .minsize .title .protocol|gui|sets up the window
.columnconfigure .rowconfigure|gui|sets how the window resizes
.add_patch|plot|draws a shape
.set_data|plot|changes what a line or image shows
.append|state|adds $0 to $on
.extend .update|state|adds more items to $on
.pop|state|takes an item out of $on
.items|calc|goes through the entries of $on
.join|calc|joins text pieces together
.split|calc|splits $on into pieces
.strip|calc|trims spaces from $on
.replace|calc|replaces part of $on
.format|calc|fills in a text template
.startswith|calc|checks how $on begins
.endswith|calc|checks how $on ends
.read .read_text .readlines|read|reads $on
.write|write|writes to $on
.write_text .write_bytes|write|writes the file $on
.writerow .writerows|write|writes a row
.mkdir|write|creates the folder $on
.exists .is_file .is_dir|calc|checks whether $on exists
.glob .rglob|read|finds files matching $0
.close|file|closes $on
.start|process|starts $on
.put .put_nowait|state|puts a message in $on
.get_nowait|state|takes the next message from $on
.copy|calc|copies $on
.reshape|calc|changes the shape of $on
.astype|calc|converts $on to another number type
.mean|calc|averages $on
.sum|calc|adds up $on
.info .debug .warning .error|print|writes a log message
.raise_for_status|net|checks that the web request worked
.set|state|updates $on
`);

const cpp = parse(`
printf fprintf Printf Form TString::Format|print|prints or formats a message
new.TFile TFile::Open|file|opens the ROOT file $0
new.TCanvas|plot|creates a drawing canvas
new.TH1F new.TH1D new.TH1I|calc|creates the 1D histogram $0
new.TH2F new.TH2D new.TH2I|calc|creates the 2D histogram $0
new.TProfile|calc|creates the profile histogram $0
new.TF1|fit|defines the function $0 for fitting or drawing
new.TTree new.TNtuple|calc|creates the tree $0
new.TChain|read|prepares to read the tree $0 from many files
new.TGraph new.TGraphErrors|plot|creates a graph
new.TLegend|plot|creates a legend
new.TLatex|plot|prepares text for a plot
new.TLine|plot|creates a line
new.TRandom3 new.TRandom|random|creates a random-number generator
.Fit|fit|fits a function to $on
.Fill|calc|adds an entry to $on
.Draw .DrawCopy|plot|draws $on
.DrawLatex .DrawLatexNDC|plot|writes text on the plot
.SaveAs .Print|write|saves or prints $on
.Write|write|writes $on to the open file
.Close|file|closes $on
.Get|read|gets the object $0 from $on
.GetEntries|calc|counts the entries in $on
.GetEntry|read|loads entry $0 from $on
.SetBranchAddress|setup|connects the branch $0 to a variable
.SetBranchStatus|setup|turns the branch $0 on or off
.Branch|setup|adds the branch $0
.AddFile|read|adds the file $0
.SetParameter .SetParameters .SetParLimits .FixParameter .SetParName|fit|sets a fit parameter
.GetParameter .GetParError|fit|reads a fitted parameter
.GetBinContent|calc|reads the contents of a bin
.SetBinContent|calc|sets the contents of a bin
.FindBin|calc|finds which bin a value falls in
.GetNbinsX .GetNbinsY|calc|counts the bins of $on
.Integral|calc|adds up the contents of $on
.Scale|calc|rescales $on
.Divide|calc|divides $on, or splits the canvas
.Add|calc|adds to $on
.Rebin .RebinX|calc|merges the bins of $on
.ProjectionX .ProjectionY|calc|makes a projection of $on
.Clone|calc|makes a copy of $on
.GetMean|calc|reads the average of $on
.GetRMS .GetStdDev|calc|reads the spread of $on
.cd|plot|makes $on the current drawing area or folder
.Update|plot|refreshes $on
.SetTitle|plot|sets the title of $on
.SetLineColor .SetMarkerColor .SetFillColor .SetMarkerStyle .SetMarkerSize .SetLineWidth .SetLineStyle .SetFillStyle .SetTextSize .SetTextFont|plot|styles $on
.SetRangeUser .SetLimits|plot|sets an axis range
.SetLogy .SetLogx .SetLogz|plot|switches an axis to a log scale
.AddEntry|plot|adds a legend entry
.IsZombie .IsOpen .is_open .good|calc|checks that $on opened properly
.LoadMacro .Macro .ProcessLine|process|runs another ROOT macro or command
gSystem.Load|setup|loads the library $0
.Load|setup|loads the library $0
.Exec|process|runs a system command
.Gaus .Uniform .Rndm .Poisson .Exp|random|draws a random number
.SetMagField .SetFieldManager|setup|sets a magnetic field
.push_back .emplace_back .insert .emplace|state|adds $0 to $on
.size|calc|counts the items in $on
.empty|calc|checks whether $on is empty
.clear|state|empties $on
.begin .end|calc|marks the start or end of $on
.find|calc|looks for $0 in $on
.at|calc|gets item $0 of $on
.c_str .str|calc|gets the text of $on
.close .open|file|opens or closes $on
.registerSubsystem|setup|adds the module $0 to $on
.registerInputManager|setup|adds an input source to $on
.run|process|runs $on
.Verbosity|setup|sets how much $on prints
std::sort|calc|sorts the items
std::replace|calc|replaces values in a list or text
.what|calc|reads the error message
.SetForceSolid .SetVisAttributes .SetColour|geometry|sets how $on is drawn
std::getline getline|read|reads a line of text
std::make_unique std::make_shared make_unique make_shared|calc|creates an object
std::move|calc|hands over ownership of $0
std::to_string|calc|turns $0 into text
std::stoi std::stod std::stof atoi atof|calc|turns text into a number
std::max max TMath::Max|calc|takes the larger value
std::min min TMath::Min|calc|takes the smaller value
std::abs std::fabs fabs abs TMath::Abs|calc|takes the size of $0, ignoring its sign
sqrt std::sqrt TMath::Sqrt|calc|takes the square root of $0
pow std::pow TMath::Power|calc|raises $0 to a power
exp std::exp TMath::Exp|calc|takes the exponential of $0
log std::log log10 std::log10|calc|takes the logarithm of $0
sin cos tan std::sin std::cos std::tan std::atan2 atan2 std::acos acos std::sinh sinh|calc|does trigonometry
malloc calloc|state|reserves memory
free|state|gives memory back
fopen|file|opens the file $0
fclose|file|closes the file
memset|state|fills memory with one value
memcpy|state|copies memory
exit std::exit gSystem.Exit|exit|ends the program
new.G4Box new.G4Tubs new.G4Cons new.G4Sphere new.G4Trd|geometry|defines the shape $0
new.G4LogicalVolume|geometry|gives a shape its material
new.G4PVPlacement|geometry|places a volume in the detector
new.G4PVReplica new.G4PVDivision|geometry|repeats a volume many times
new.G4VisAttributes|geometry|sets how a volume is drawn
G4NistManager::Instance|geometry|gets the standard materials list
.FindOrBuildMaterial|geometry|looks up the material $0
.SetUserInitialization .SetUserAction|setup|registers a part of the simulation with Geant4
.BeamOn|calc|runs $0 simulated events
.Initialize|setup|gets $on ready
.SetSensitiveDetector .AddNewDetector|setup|makes a volume record hits
.GetTotalEnergyDeposit|calc|reads the energy left in this step
`);

const js = parse(`
console.log console.info console.warn console.error console.debug|print|writes a message to the console
document.getElementById document.querySelector|page|finds an element on the page
document.querySelectorAll document.getElementsByClassName|page|finds matching elements on the page
document.createElement|page|creates a new $0 element
.addEventListener|page|sets what runs when $0 happens
.appendChild .append .prepend .insertBefore|page|adds something to $on
.remove .removeChild|page|removes something from the page
.setAttribute|page|sets the attribute $0
.preventDefault|page|stops the browser's normal behaviour
.classList.add .classList.remove .classList.toggle|page|changes the element's style class
.toggle|page|switches something on or off
fetch axios.get axios|net|requests $0 from the web
axios.post|net|sends data to $0
.json|calc|reads the reply as JSON
JSON.parse|calc|turns JSON text into data
JSON.stringify|calc|turns data into JSON text
localStorage.getItem sessionStorage.getItem|read|reads the saved value $0
localStorage.setItem sessionStorage.setItem|write|saves the value $0 in the browser
setTimeout|wait|schedules something to run later
setInterval|wait|repeats something on a timer
clearTimeout clearInterval|wait|cancels a timer
requestAnimationFrame|page|runs before the next screen redraw
.map|calc|makes a new list by changing every item of $on
.filter|calc|keeps only the matching items of $on
.reduce|calc|combines the items of $on into one value
.forEach|calc|goes through every item of $on
.find .findIndex|calc|finds the first matching item in $on
.some .every|calc|checks the items of $on against a test
.includes|calc|checks whether $on contains $0
.sort|calc|sorts $on
.push .unshift|state|adds $0 to $on
.pop .shift|state|takes an item out of $on
.slice|calc|takes part of $on
.splice|state|adds or removes items in $on
.join|calc|joins the items of $on into text
.split|calc|splits $on into pieces
.trim|calc|trims spaces from $on
.replace .replaceAll|calc|replaces part of $on
.toFixed|calc|rounds $on for display
.toUpperCase .toLowerCase|calc|changes the case of $on
.concat|calc|joins lists together
.then|wait|continues when the result is ready
.catch|wait|handles a failure
Object.keys Object.values Object.entries|calc|lists what is inside $0
Object.assign|state|copies values into $0
Array.from|calc|makes a list from $0
Array.isArray|calc|checks whether $0 is a list
Math.max|calc|takes the largest value
Math.min|calc|takes the smallest value
Math.floor Math.ceil Math.round Math.trunc|calc|rounds a number
Math.random|random|picks a random number
Math.sqrt Math.pow Math.abs Math.hypot|calc|does a calculation
parseInt parseFloat Number|calc|turns $0 into a number
String|calc|turns $0 into text
alert|page|shows a pop-up message
Promise.all|wait|waits for several things to finish
new.Promise|wait|sets up something that finishes later
new.Date Date.now|calc|gets a date or time
new.Map new.Set|calc|makes an empty collection
new.Error|calc|prepares an error
fs.readFileSync fs.readFile fs.promises.readFile|read|reads the file $0
fs.writeFileSync fs.writeFile fs.promises.writeFile|write|writes the file $0
fs.existsSync|calc|checks whether $0 exists
path.join path.resolve|calc|builds a file path
express|net|creates a web server
.listen|net|starts listening for visitors
.send|net|sends a reply
react.useState useState|state|remembers a value between redraws
react.useEffect useEffect|page|runs after the page is drawn
react.useRef useRef|state|keeps a reference between redraws
.getContext|page|gets the drawing tools for $on
.fillRect .strokeRect .arc .lineTo .moveTo .fillText .stroke .fill .beginPath|plot|draws on the canvas
.play|page|starts playback
process.exit|exit|ends the program
child_process.exec child_process.spawn child_process.execSync exec spawn execSync|process|starts another program
`);

const java = parse(`
System.out.println System.out.print System.out.printf System.err.println|print|prints a message
System.exit|exit|ends the program
System.currentTimeMillis System.nanoTime|calc|notes the current time
.add .put .addAll .offer .push|state|adds $0 to $on
.remove .poll .pop|state|takes an item out of $on
.get .getOrDefault|calc|looks up $0 in $on
.size .length|calc|counts the items in $on
.isEmpty|calc|checks whether $on is empty
.contains .containsKey|calc|checks whether $on contains $0
.equals .equalsIgnoreCase|calc|compares $on with $0
.append|state|adds $0 to the text being built
.toString|calc|turns $on into text
.split|calc|splits $on into pieces
.trim|calc|trims spaces from $on
.substring|calc|takes part of $on
.stream|calc|goes through the items of $on
.map|calc|changes every item
.filter|calc|keeps only matching items
.collect .toList|calc|gathers the results
.forEach|calc|goes through every item of $on
.sort Collections.sort Arrays.sort|calc|sorts the items
.readLine .nextLine .nextInt .next .read|read|reads the next piece of input
.hasNext .hasNextLine|calc|checks whether there is more to read
.write|write|writes to $on
.close|file|closes $on
.start|process|starts $on
.printStackTrace|print|prints details of the error
new.Scanner|read|prepares to read input
new.File|calc|points at the file $0
new.FileReader new.BufferedReader|read|opens a file for reading
new.FileWriter new.PrintWriter new.BufferedWriter|write|opens a file for writing
new.ArrayList new.HashMap new.HashSet new.LinkedList new.TreeMap new.ArrayDeque|calc|makes an empty collection
new.StringBuilder|calc|starts building a piece of text
new.Random|random|creates a random-number generator
new.Thread|process|prepares work to run in the background
new.ProcessBuilder|process|prepares to start another program
Integer.parseInt Double.parseDouble Integer.valueOf|calc|turns $0 into a number
String.format String.valueOf|calc|builds a piece of text
Math.max|calc|takes the larger value
Math.min|calc|takes the smaller value
Math.sqrt Math.pow Math.abs Math.floor Math.round Math.random|calc|does a calculation
Files.readAllLines Files.readString Files.lines|read|reads the file $0
Files.write Files.writeString|write|writes the file $0
Thread.sleep|wait|waits for a while
`);

const m = parse(`
disp fprintf display|print|prints a message
sprintf num2str string|calc|builds a piece of text
error|exit|stops with an error message
warning|print|shows a warning
load readtable readmatrix csvread xlsread importdata fread textscan imread audioread|read|reads data from $0
save writetable writematrix csvwrite xlswrite imwrite audiowrite saveas exportgraphics print|write|saves data to a file
fopen|file|opens the file $0
fclose|file|closes a file
figure|plot|opens a figure window
plot plot3|plot|draws a line
scatter scatter3|plot|draws points
histogram hist|plot|draws a histogram
bar barh|plot|draws bars
surf mesh surfc|plot|draws a 3D surface
imagesc imshow image pcolor contour contourf|plot|draws an image or heatmap
errorbar|plot|draws points with error bars
semilogx semilogy loglog|plot|draws a line on log axes
subplot tiledlayout nexttile|plot|chooses a panel of the figure
hold|plot|keeps earlier drawings when adding more
xlabel ylabel zlabel|plot|labels an axis
title sgtitle|plot|sets the title
legend|plot|adds a legend
colorbar colormap|plot|sets the colour scale
xlim ylim axis grid set|plot|adjusts the axes
drawnow|plot|refreshes the figure
close|plot|closes figure windows
clear clearvars|state|clears saved variables
clc|print|clears the command window
tic|calc|starts a stopwatch
toc|calc|reads the stopwatch
pause|wait|pauses
zeros|calc|makes an array of zeros
ones|calc|makes an array of ones
eye|calc|makes an identity matrix
linspace colon|calc|makes evenly spaced numbers
meshgrid ndgrid|calc|makes a coordinate grid
rand randn randi randperm|random|makes random numbers
rng|random|fixes the random numbers so runs can be repeated
size numel length ndims|calc|measures the size of $0
sum|calc|adds up $0
mean|calc|averages $0
median|calc|finds the middle value of $0
std var|calc|measures the spread of $0
max|calc|finds the largest value
min|calc|finds the smallest value
abs|calc|takes the size of $0, ignoring sign
sqrt exp log log10 sin cos tan atan2|calc|does a calculation on $0
fft fft2|calc|turns a signal into frequencies
ifft|calc|turns frequencies back into a signal
filter filtfilt conv conv2|calc|filters a signal
find|calc|finds where a condition holds
sort|calc|sorts $0
unique|calc|finds the distinct values in $0
cumsum|calc|makes a running total
diff|calc|takes the difference between neighbours
reshape repmat permute squeeze|calc|rearranges $0
interp1 interp2|calc|fills in values between known points
polyfit fit lsqcurvefit nlinfit|fit|fits a curve to the data
polyval|calc|evaluates a polynomial
fminsearch fminunc fmincon fminbnd|fit|searches for the lowest value
fzero fsolve|calc|solves an equation
ode45 ode15s ode23|calc|solves a differential equation
integral trapz quad|calc|works out an area under a curve
eig svd inv det|calc|does matrix algebra on $0
isempty|calc|checks whether $0 is empty
isfield isnan strcmp strcmpi ismember exist|calc|checks something about $0
cellfun arrayfun structfun|calc|applies a function to every item
struct|calc|makes a structure
addpath|setup|adds a folder of functions
system unix dos|process|runs a system command
run|process|runs another script
input|ask|asks the person for input
`);

const sh = parse(`
echo printf|print|prints a message
cd|state|moves into the folder $0
mkdir|write|creates the folder $0
rm rmdir|write|deletes files
cp rsync|write|copies files
mv|write|moves or renames files
ln|write|makes a link to a file
touch|write|creates an empty file
chmod chown|write|changes file permissions
ls find|read|lists files
cat head tail less more|read|shows the contents of a file
grep egrep fgrep rg|calc|searches for matching text
sed|calc|edits text as it passes through
awk|calc|picks out or adds up columns of text
sort|calc|sorts lines
uniq|calc|removes repeated lines
wc|calc|counts lines, words or characters
cut tr paste xargs|calc|rearranges text
tee|write|shows the output and also saves it
curl wget|net|downloads something from the web
ssh scp|net|works with another computer
tar zip unzip gzip gunzip|write|packs or unpacks files
python python3 node java Rscript perl ruby|process|runs a program written in another language
root root.exe|process|runs ROOT
matlab octave|process|runs MATLAB code
bash sh zsh source .|process|runs another shell script
make cmake ninja gcc g++ clang javac cargo npm pip pip3 conda apt apt-get brew yum|setup|builds or installs software
docker podman singularity apptainer|process|works with a container
git|setup|uses Git version control
condor_submit sbatch qsub bsub|process|submits a job to the computing cluster
hadd|write|merges ROOT files
sleep|wait|waits $0 seconds
wait|wait|waits for background work to finish
read|ask|reads a line of input
set shopt|setup|changes how the script behaves
export|setup|makes a setting available to other programs
trap|setup|sets what happens if the script is interrupted
shift|state|moves on to the next argument
unset|state|removes a setting
kill|process|stops a program
date|calc|gets the date or time
test [ [[|calc|checks a condition
true false :|calc|does nothing
basename dirname realpath|calc|works out part of a file path
eval exec|process|runs a command
seq|calc|makes a run of numbers
mail|net|sends an email
module|setup|loads software on the cluster
`);

const KB = { py, cpp, js, java, m, sh, html: js };
export function lookup(lang, ext) {
  if (!ext) return null;
  const kb = KB[lang], k = ext.replace(/^new /, 'new.').replace(/<.*/s, ''), last = '.' + k.split(/\.|::/).pop();
  return kb?.get(k) || (lang === 'py' && k.startsWith('matplotlib.pyplot') ? kb.get(last) : null) || (/^\.|\w[.]\w/.test(k) && !k.startsWith('new.') ? kb?.get('.' + k.split('.').slice(-2).join('.')) || kb?.get(last) : null) || null;
}
export const KIND_FACT = { read: 'Reads files or saved data', write: 'Writes or changes files', file: 'Opens files', plot: 'Draws plots', print: 'Prints messages', net: 'Uses the network', process: 'Starts other programs or background work', random: 'Uses random numbers', fit: 'Fits or trains', ml: 'Uses a model', gui: 'Works with a window', page: 'Changes or reads the web page', exit: 'Can end the program', ask: 'Asks for input', wait: 'Waits', geometry: 'Builds detector geometry' };

// First word of a function name -> how to say it.
export const VERBS = { get: 'Gets', fetch: 'Fetches', load: 'Loads', read: 'Reads', parse: 'Works out the parts of', write: 'Writes', save: 'Saves', store: 'Stores', export: 'Exports', dump: 'Writes out', make: 'Makes', create: 'Creates', build: 'Builds', generate: 'Generates', gen: 'Generates', init: 'Sets up', initialize: 'Sets up', setup: 'Sets up', configure: 'Sets up', config: 'Sets up', set: 'Sets', update: 'Updates', refresh: 'Refreshes', reset: 'Resets', clear: 'Clears', remove: 'Removes', delete: 'Deletes', del: 'Deletes', add: 'Adds', append: 'Adds', insert: 'Inserts', push: 'Adds', pop: 'Takes out', compute: 'Computes', calc: 'Calculates', calculate: 'Calculates', count: 'Counts', sum: 'Adds up', average: 'Averages', eval: 'Evaluates', evaluate: 'Evaluates', estimate: 'Estimates', measure: 'Measures', fit: 'Fits', train: 'Trains', predict: 'Predicts', classify: 'Classifies', score: 'Scores', plot: 'Plots', draw: 'Draws', render: 'Draws', show: 'Shows', display: 'Shows', hide: 'Hides', print: 'Prints', log: 'Logs', run: 'Runs', start: 'Starts', stop: 'Stops', launch: 'Starts', execute: 'Runs', process: 'Processes', handle: 'Handles', check: 'Checks', validate: 'Checks', verify: 'Checks', test: 'Tests', find: 'Finds', search: 'Searches for', select: 'Selects', pick: 'Picks', filter: 'Filters', sort: 'Sorts', merge: 'Merges', combine: 'Combines', join: 'Joins', split: 'Splits', convert: 'Converts', transform: 'Transforms', normalize: 'Normalises', scale: 'Rescales', clamp: 'Keeps within limits:', clean: 'Cleans', format: 'Formats', encode: 'Encodes', decode: 'Decodes', open: 'Opens', close: 'Closes', connect: 'Connects', send: 'Sends', receive: 'Receives', download: 'Downloads', upload: 'Uploads', copy: 'Copies', move: 'Moves', apply: 'Applies', index: 'Indexes', list: 'Lists', extract: 'Extracts', collect: 'Collects', register: 'Registers', try: 'Tries to', poll: 'Keeps checking', zoom: 'Zooms', smooth: 'Smooths', book: 'Creates', analyze: 'Analyses', analyse: 'Analyses', simulate: 'Simulates', toggle: 'Switches', submit: 'Submits', prepare: 'Prepares', persist: 'Saves', package: 'Packages', inspect: 'Inspects', construct: 'Builds', end: 'Finishes', begin: 'Starts', match: 'Matches', assign: 'Assigns', crop: 'Crops', resize: 'Resizes', augment: 'Augments' };
