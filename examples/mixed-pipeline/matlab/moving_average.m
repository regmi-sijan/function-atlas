function out = moving_average(in, half_width)
% MOVING_AVERAGE Replaces each value with the average of its neighbours.
  n = numel(in);
  out = zeros(size(in));
  for k = 1:n
    [first, last] = window_limits(k, half_width, n);
    out(k) = mean(in(first:last));
  end
end

function [first, last] = window_limits(k, half_width, n)
% Keep the window inside the data.
  first = max(1, k - half_width);
  last = min(n, k + half_width);
end
