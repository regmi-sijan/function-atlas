% Smooth the mass spectrum and save a picture of it.
data = readtable('output/masses.csv');
edges = linspace(0, 0.6, 121);
counts = histcounts(data.mass_gev, edges);
smooth = moving_average(counts, 3);
figure;
plot(edges(1:end-1), counts, '.');
hold on;
plot(edges(1:end-1), smooth, 'LineWidth', 2);
xlabel('Mass [GeV]');
saveas(gcf, 'output/smooth.png');
