pos = readtable("group_11_mocap.csv");
acc = readtable("dataset.csv");
pos_start_time = "2026-04-13 03.11.05.740 PM";
pos_clean = pos(6:height(pos), {'Type','RigidBody_4','RigidBody_5','RigidBody_6'});
pos_clean.Properties.VariableNames = {'Time', 'X_pos', 'Y_pos','Z_pos'};

%Get both datasets on the same time representation standard for comparison,
%convert position to meters
pos_clean.Time = pos_clean.Time + posixtime(datetime(pos_start_time, 'InputFormat', 'yyyy-MM-dd hh.mm.ss.SSS a', 'TimeZone', 'UTC'));
pos_clean.X_pos = pos_clean.X_pos/1000;
pos_clean.Y_pos = pos_clean.Y_pos/1000;
pos_clean.Z_pos = pos_clean.Z_pos/1000;


acc.Time = posixtime(datetime(acc.Time, 'InputFormat', 'yyyy-MM-dd''T''HH:mm:ss.SSSZ', 'TimeZone', 'UTC'));

combinedTable = table();
for i = 1:height(acc)
    [~, idx] = min(abs(pos_clean.Time - acc.Time(i)));
    combinedTable(i, :) = [acc(i, :), pos_clean(idx, 2:4)];
end

writetable(combinedTable, 'pos_accel_data.csv');