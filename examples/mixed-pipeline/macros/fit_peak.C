#include <TCanvas.h>
#include <TF1.h>
#include <TH1D.h>
#include <fstream>
#include <iostream>
#include <string>

// Read the masses from the CSV file into a histogram.
TH1D *load_masses(const std::string &path)
{
  TH1D *hist = new TH1D("mass", "Photon pair mass;Mass [GeV];Pairs", 120, 0, 0.6);
  std::ifstream input(path);
  std::string line;
  std::getline(input, line);  // skip the header
  while (std::getline(input, line))
  {
    hist->Fill(std::stod(line));
  }
  return hist;
}

// A Gaussian peak on top of a falling background.
TF1 *peak_model()
{
  TF1 *model = new TF1("model", "gaus(0) + expo(3)", 0.05, 0.4);
  model->SetParameters(200, 0.135, 0.012, 5, -4);
  return model;
}

void draw_result(TH1D *hist, TF1 *model)
{
  TCanvas *canvas = new TCanvas("canvas", "Fit", 800, 600);
  hist->Draw("E");
  model->Draw("same");
  canvas->SaveAs("output/fit.png");
}

// Fit the pion peak and print its position and width.
void fit_peak(const char *path = "output/masses.csv")
{
  TH1D *hist = load_masses(path);
  if (hist->GetEntries() == 0)
  {
    std::cerr << "No events in " << path << std::endl;
    return;
  }
  TF1 *model = peak_model();
  hist->Fit(model, "RQ");
  std::cout << "Peak at " << model->GetParameter(1) << " GeV, width " << model->GetParameter(2) << std::endl;
  draw_result(hist, model);
}
